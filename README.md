# URL Shortener (Go)

A URL shortening REST API in Go with PostgreSQL. Phase 1 implements the
[roadmap.sh URL Shortening Service](https://roadmap.sh/projects/url-shortening-service) project:
create, read, update and delete short links, and read how often each was accessed.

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

## API

Request bodies are JSON: `{"url": "https://..."}`. Errors are JSON: `{"error": "..."}`.

| Method   | Path                    | Success | Errors     |
|----------|-------------------------|---------|------------|
| `POST`   | `/shorten`              | 201     | 400        |
| `GET`    | `/shorten/{code}`       | 200     | 404        |
| `PUT`    | `/shorten/{code}`       | 200     | 400, 404   |
| `DELETE` | `/shorten/{code}`       | 204     | 404        |
| `GET`    | `/shorten/{code}/stats` | 200     | 404        |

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
`stats` does not count.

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
internal/httpapi    HTTP handlers and JSON
migrations          SQL schema
frontend            Angular app (see frontend/README.md)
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

## Frontend

An Angular single-page app in `frontend/` for creating, opening, inspecting, editing and deleting short links.
It runs against an in-memory mock by default. See [frontend/README.md](frontend/README.md).
