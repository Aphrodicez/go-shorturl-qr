# Frontend

The phase 1 web frontend for the URL shortener: an Angular single-page app for creating, opening, inspecting, editing and deleting short links.

Routes:

- `/` — create a short link and see the links created in this browser
- `/links/:code` — details and stats for a link; edit or delete it
- `/:code` — opens the short link (redirects to its target URL)

## Requirements

Node.js 22.22 or newer (required by Angular 22.3). Then install dependencies:

```bash
npm install
```

## Run with the mock API

```bash
npm start
```

Open http://localhost:4200. In development the app uses an in-memory mock of the API, so no backend is needed. Mock data lives in memory and resets when the page reloads.

## Run against the Go API

1. In `src/environments/environment.development.ts`, set `useMockApi: false`.
2. Start the Go API on port 8080.
3. Run `npm start` and open http://localhost:4200.

The dev server proxies `/api/*` to `http://localhost:8080/*` (see `proxy.conf.json`), so `/api/shorten` reaches the API as `/shorten`.

## Tests

```bash
npx ng test --watch=false
```

## Build

```bash
npx ng build
```

The production build is written to `dist/frontend/browser`; those are the files to serve. It talks to the real API at `/api` (the mock is off).

## Production notes

- Serve the files in `dist/frontend/browser`, and configure the host to return `index.html` for unknown paths (SPA fallback). Without it, every short link `<origin>/<code>` returns 404.
- The app always calls `/api/...` on its own origin, so the frontend and the API must share one origin, with `/api/*` forwarded to the Go API as `/*`.
- Redirects happen in the browser in phase 1: `/:code` calls `GET /shorten/{code}` (which counts an access), then navigates to the target. Only `http` and `https` targets are followed.

## Deploy on Cloudflare Pages

`functions/api/[[path]].ts` is a Pages Function that forwards `/api/*` to the Go API with the `/api` prefix removed. Pages serves `index.html` for unknown paths on its own, so short links work without extra config.

Set one environment variable in the Pages project:

| Variable | Example |
|---|---|
| `API_ORIGIN` | `https://shorturl-api-xxxx.a.run.app` |

Build command `npx ng build`, output directory `dist/frontend/browser`, root directory `frontend`.

To try it locally with the Go API on port 8080:

```bash
npx ng build
npx wrangler pages dev dist/frontend/browser --binding API_ORIGIN=http://localhost:8080
```
