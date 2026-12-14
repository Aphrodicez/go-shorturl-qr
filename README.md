# URL Shortener (Go)

A URL shortening REST API in Go with PostgreSQL. Phase 1 implements the
[roadmap.sh URL Shortening Service](https://roadmap.sh/projects/url-shortening-service) project:
create, read, update and delete short links, and read how often each was accessed.

Live: https://go-shorturl-qr.pages.dev (limited to 500 API requests per day across all users).

This is a learning project, built with an AI coding assistant. I made the design decisions, reviewed every
change, and deployed and load-tested it myself.

## Run locally

Requires Go 1.26+ and Docker.

```bash
docker compose up -d db
DATABASE_URL=postgres://shorturl:shorturl@localhost:5432/shorturl go run ./cmd/server
```

If port 5432 is taken, start the database with `DB_PORT=5433 docker compose up -d db` and use port 5433 in `DATABASE_URL`.

| Variable       | Required | Default | Meaning                        |
|----------------|----------|---------|--------------------------------|
| `DATABASE_URL` | yes      |         | PostgreSQL connection string   |
| `PORT`         | no       | `8080`  | HTTP port                      |
| `DAILY_REQUEST_LIMIT` | no | `500` | API requests per UTC day for all clients together; `0` turns it off |
| `PUBLIC_BASE_URL` | no |  | Site the short links live on, e.g. `https://go-shorturl-qr.pages.dev`; QR codes are off without it |

The server creates its tables on start (`migrations/*.sql`, embedded in the binary).

## API

Request bodies are JSON: `{"url": "https://..."}`. Errors are JSON: `{"error": "..."}`.

| Method   | Path                    | Success | Errors     |
|----------|-------------------------|---------|------------|
| `POST`   | `/shorten`              | 201     | 400        |
| `GET`    | `/shorten/{code}`       | 200     | 404        |
| `PUT`    | `/shorten/{code}`       | 200     | 400, 404   |
| `DELETE` | `/shorten/{code}`       | 204     | 404        |
| `GET`    | `/shorten/{code}/stats` | 200     | 404        |
| `GET`    | `/shorten/{code}/qr`    | 200 PNG | 404        |
| `GET`    | `/health`               | 200     |            |

Once the daily limit is used up, every endpoint except `/health` answers 429.

A link looks like this; `stats` adds `accessCount`:

```json
{
  "id": 1,
  "url": "https://www.example.com/some/long/url",
  "shortCode": "I5OeTce",
  "createdAt": "2026-12-09T09:52:07Z",
  "updatedAt": "2026-12-09T09:52:07Z"
}
```

`GET /shorten/{code}` counts as one access (in the roadmap.sh model, a frontend fetches the URL and then redirects).
`stats` and `qr` do not count. `qr` is a 256 px PNG of `PUBLIC_BASE_URL/{code}`.

Validation: the URL must be absolute `http` or `https` with a host, at most 2048 characters.
The body must be a single JSON object with only `url`, at most 1 MiB. Anything else is a 400.

## Tests

```bash
go test -race ./...          # unit + integration (needs Docker)
go test -race -short ./...   # unit tests only
```

Integration tests start a real PostgreSQL 16 with [testcontainers](https://golang.testcontainers.org/).

## Layout

```
cmd/server          wiring: config, database pool, HTTP server
internal/shortcode  random base62 codes
internal/link       Link type, validation, Store (PostgreSQL), Service
internal/httpapi    HTTP handlers, JSON, QR codes, daily limit middleware
internal/quota      daily request counter (PostgreSQL)
internal/db         runs migrations at startup
migrations          SQL schema, embedded with go:embed
frontend            Angular app and Cloudflare Pages proxy (see frontend/README.md)
deploy/killswitch   Cloud Run function that turns off billing at the budget
loadtest            k6 script
```

## Design decisions

**Random 7-character base62 codes with retry.** Codes come from `crypto/rand`, so they cannot be guessed
from earlier ones the way sequential IDs can. 62^7 is about 3.5 trillion codes, so collisions are rare.
When one happens, the database's unique constraint rejects the insert and the service tries a new code,
up to 5 times. Bytes are drawn with rejection sampling so every character is equally likely.

**Counting accesses in one `UPDATE`.** `UPDATE urls SET access_count = access_count + 1 ... RETURNING ...`
does the increment inside PostgreSQL. Reading the count, adding one in Go and writing it back would lose
updates when two requests run at the same time. An integration test sends 50 concurrent requests and
checks the count is exactly 50.

**Layers.** Handlers only deal with HTTP and JSON, the service holds the rules (validation, retry), and
the store holds SQL. Each layer depends on an interface, so handlers are tested with a fake service and the
service with a fake store; only the store needs a real database.

**A global daily limit instead of per-IP rate limiting.** The goal is a hard cap on cost, not fairness
between users. One row per UTC day is incremented with an `INSERT ... ON CONFLICT DO UPDATE ... RETURNING`,
so concurrent requests are counted exactly, and the count survives restarts because it lives in PostgreSQL.

## Frontend

An Angular single-page app in `frontend/` for creating, opening, inspecting, editing and deleting short links.
In development it runs against an in-memory mock. See [frontend/README.md](frontend/README.md).

## Deployment

```
browser → Cloudflare Pages (Angular + /api proxy function) → Cloud Run (Go API) → Neon PostgreSQL
```

- **Cloudflare Pages** serves the Angular build. A Pages Function forwards `/api/*` to Cloud Run with the
  `/api` prefix removed, so the browser only talks to one origin and the API needs no CORS.
- **Cloud Run** (`asia-southeast1`) runs the distroless image from the `Dockerfile`: 1 vCPU, 512 MiB,
  min 0 and max 1 instance, billed per request. It uses its own service account, which can read only the
  `DATABASE_URL` secret in Secret Manager. On SIGTERM the server stops accepting requests and finishes
  the ones in flight before exiting.
- **Neon** free tier in Singapore. The database sleeps when idle, so the first request after a pause is
  slower; the server allows 10 s to connect on start.

### Cost guard

Three limits keep the bill near zero:

1. `DAILY_REQUEST_LIMIT=500` in the API.
2. `--max-instances=1` on Cloud Run.
3. A 10 THB monthly budget with alerts at 50% and 100%. It publishes to Pub/Sub, and
   [`deploy/killswitch`](deploy/killswitch) unlinks billing from the project once cost reaches the budget.

Limits: billing data arrives hours late, so the kill switch acts after the budget is passed, not at it.
The `*.run.app` URL is public too, because the Pages proxy calls it without credentials; the daily limit
and max instances cover that path as well.

### Load test

[`loadtest/lookup.js`](loadtest/lookup.js) (k6) creates 20 links, then calls `GET /shorten/{code}` (the lookup a
redirect makes, which also writes the access count) at a constant rate, and deletes the links afterwards.
Run on 2026-12-14 against the live Cloud Run URL, from Bangkok, with the daily limit raised for the test:

| Rate | Requests | Errors | p50 | p95 | p99 |
|------|----------|--------|-----|-----|-----|
| 20 req/s for 60 s | 1,201 | 0 | 53 ms | 256 ms | 594 ms |
| 50 req/s for 60 s | 3,000 | 0 | 54 ms | 72 ms | 137 ms |

One Cloud Run instance (1 vCPU) and Neon's free tier; times include the network trip to Singapore.
The first stage started on a freshly deployed revision, so its tail includes the warm-up.

```bash
k6 run -e API=https://<cloud-run-url> loadtest/lookup.js
```

The test's requests count toward today's quota too, so after lowering the limit again, clear today's counter
or the site answers 429 until midnight UTC:

```sql
DELETE FROM daily_quota WHERE day = (now() AT TIME ZONE 'UTC')::date;
```

### Deploy commands

```bash
# API
docker build --platform linux/amd64 -t asia-southeast1-docker.pkg.dev/<project>/shorturl/api:<tag> .
docker push asia-southeast1-docker.pkg.dev/<project>/shorturl/api:<tag>
gcloud run deploy shorturl-api --image=asia-southeast1-docker.pkg.dev/<project>/shorturl/api:<tag> \
  --region=asia-southeast1 --project=<project>

# Frontend (from frontend/)
npx ng build && npx wrangler pages deploy --branch=main
```

The first deploy also needs the service account, the `database-url` secret and the Cloud Run flags above
(`--service-account`, `--set-secrets=DATABASE_URL=database-url:latest`, `--max-instances=1`,
`--min-instances=0`, `--cpu-throttling`, `--allow-unauthenticated`).
