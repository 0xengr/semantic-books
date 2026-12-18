# Deployment Guide

This guide covers running the complete app locally with Docker Compose and preparing a public deployment where the **owner supplies the hosting account and the OpenCode Go secret**. The public URL is only live once owner credentials and a reachable host are provided; otherwise this document plus the Docker Compose setup is the deployment handoff.

## 1. Local Docker Compose

### Prerequisites

- Docker with Compose v2 (`docker compose version`).
- An `OPENCODE_API_KEY` from the owner's OpenCode Go subscription. It is required for query embeddings and for the first-time LanceDB build from the committed snapshot.
- Optional override variables from `.env.example` (`OPENCODE_EMBEDDINGS_URL`, `OPENCODE_EMBEDDING_MODEL`, `OPENCODE_EMBEDDING_DIMENSIONS`, `API_BASE_URL`).

### Configure and start

```bash
cp .env.example .env
# Edit .env and set OPENCODE_API_KEY=... (never commit .env)
docker compose up --build
```

For a detached run that waits for both health checks:

```bash
docker compose up --build -d --wait
```

Open http://localhost:3000 (web) and http://localhost:3001/health (API). Port 3001 is published in the local Compose file for smoke checks; in production keep the API private/internal (see §2).

### What the Compose stack does

- **API (`apps/api/Dockerfile`)**
  - Installs production workspace dependencies into a Bun `1.4.5` image and runs as the non-root `bun` user.
  - Runs `scripts/docker-entrypoint.sh`:
    1. Fails fast with a clear log if `OPENCODE_API_KEY` is missing or whitespace-only.
    2. Checks for `/app/.data/lancedb/books.lance` on the mounted `lancedb-data` volume.
    3. If absent, builds LanceDB from `/app/data/catalog/books.json` with `bun scripts/embed.ts` (calling OpenCode Go for all 2,000 works; expect this to take several minutes on a fresh volume) and writes the embedding manifest.
    4. If present, reuses the volume without embedding calls.
    5. Starts the Hono API on `0.0.0.0:3001`.
  - Health check: `GET /health`.
- **Web (`apps/web/Dockerfile`)**
  - Multi-stage Node `22` image with Bun used for the frozen-lockfile workspace install and Next.js standalone build.
  - Runs the standalone Next.js server as the non-root `node` user, configured with `API_BASE_URL=http://api:3001`.
  - Health check: `GET /` on port 3000.
  - Receives **no** `OPENCODE_API_KEY`; the key stays only in the API service environment and is never baked into public assets.
- **Persistence:** the named volume `lancedb-data` is mounted at `/app/.data/lancedb`. `docker compose restart api` reuses it. `docker compose down` keeps it; `docker compose down -v` deletes it and forces a clean rebuild on the next start.

The key is read from the shell environment or the gitignored `.env` for Compose variable substitution; `.dockerignore` excludes `.env*` so it cannot enter either image.

### Smoke checks

```bash
curl http://localhost:3001/health
curl 'http://localhost:3001/api/books/search?q=memory&mode=auto&limit=3'
curl 'http://localhost:3001/api/books/popular?limit=3'
curl http://localhost:3001/api/categories

# Use an id returned by search for detail and similar
curl http://localhost:3001/api/books/<work-id>
curl 'http://localhost:3001/api/books/<work-id>/similar?limit=3'

curl http://localhost:3000/
curl 'http://localhost:3000/search?q=memory'
curl http://localhost:3000/books/<work-id>
```

Check status and logs with `docker compose ps` and `docker compose logs -f api web`. Logs include embedding progress and API startup; the secret is never logged.

## 2. Public / hosted deployment

The MVP has two containers (API and web) and a persistent LanceDB volume. The owner chooses and creates the hosting account and supplies `OPENCODE_API_KEY`; the agent can prepare images, config, and the walkthrough.

### Hosting requirements

| Requirement | Why |
|---|---|
| Ability to run **two containers/services** from the repository's Dockerfiles, or one container/VM running Docker Compose | API and web are separate processes; web reaches API over the internal network. |
| **Persistent disk/volume** mounted at `/app/.data/lancedb` (recommended), or a writable startup disk if rebuilding on each boot | Persists the ~577 MB LanceDB index built from the committed snapshot and avoids re-embedding on every restart. |
| **Server-side secret storage** for `OPENCODE_API_KEY`, injected only into the API container | Query embeddings and first-time index builds need the key; it must not reach the browser or web image. |
| Outbound network from API to `https://opencode.ai/inference/go/openai/v1/embeddings` (or configured `OPENCODE_EMBEDDINGS_URL`) | First-time build and query embedding calls. |
| Disk space for images plus the index volume (plan ~2 GB free) | Bun/Node images, dependencies, snapshot, and LanceDB files. |
| HTTPS/TLS termination and a public HTTP port for the web service | Browser access; a platform load balancer or reverse proxy (Caddy/Nginx) can provide TLS. |
| Private internal networking from web to API | Web server components call `API_BASE_URL`; API does not need to be publicly exposed. |

A simple deployment can be a single VM running Docker Compose behind a TLS reverse proxy (only port 80/443 published; API kept on the internal Compose network). A container platform that supports multiple services and a persistent volume also works; pick a free/low-cost provider only after owner approval. Serverless platforms without a persistent writable disk will rebuild embeddings on cold starts and are not recommended unless that cost is acceptable.

### Required runtime configuration

| Service | Variable | Required | Example / default | Notes |
|---|---|---|---|---|
| API | `OPENCODE_API_KEY` | **Yes** | owner-supplied secret | Server-side only; never pass to web or bake into the image. Missing/blank fails fast with a clear error. |
| API | `LANCEDB_PATH` | No | `/app/.data/lancedb` | Must point at the mounted persistent volume in Compose. |
| API | `SNAPSHOT_PATH` | No | `/app/data/catalog/books.json` | Committed snapshot baked into the API image. |
| API | `PORT` | No | `3001` | Internal listening port. |
| API | `API_HOST` | No | `0.0.0.0` | Bind address. |
| API | `OPENCODE_EMBEDDINGS_URL`, `OPENCODE_EMBEDDING_MODEL`, `OPENCODE_EMBEDDING_DIMENSIONS` | No | `https://opencode.ai/inference/go/openai/v1/embeddings`, `qwen3-embedding-8b`, `4096` | Changing model/dimensions is a spec change and requires a matching index rebuild. |
| Web | `API_BASE_URL` | No (set by Compose) | `http://api:3001` | Internal API URL reachable from the web container; not a secret. |
| Web | `PORT`, `HOSTNAME` | No | `3000`, `0.0.0.0` | Next standalone server settings. Web needs no embedding key and no volume. |

For a platform where service DNS differs from Compose, set `API_BASE_URL` to the platform's internal API URL (for example `http://<internal-api-host>:3001`). The browser never calls the API directly from the current UI; server components call it, so the URL must be reachable from the web container.

### Deployment steps

1. **Owner setup:** create/approve the hosting account, add the server-side secret `OPENCODE_API_KEY`, and provide access (or run the deploy with the owner).
2. **Build images:** build `apps/api/Dockerfile` and `apps/web/Dockerfile` with the repository root as build context, then push to the platform registry or use the platform's repo build. Do not pass secrets as build arguments.
3. **Configure storage and env:** mount a persistent volume at `/app/.data/lancedb` for API (the image directory is owned by the `bun` user), set API env/secret, and set web `API_BASE_URL` to the internal API address.
4. **Start API first:** wait for its health check (`/health`). On a fresh volume, logs should show index building (`embedded: 2000`) and then `API listening`; on a reused volume, logs show `Reusing existing LanceDB index`. A missing key exits immediately with an `OPENCODE_API_KEY` error in the logs.
5. **Start web:** wait for its health check (`/`) and confirm it can reach API. Only the web service should be publicly exposed; keep API internal or firewall it.
6. **Smoke test the public URL:** health, search in all three modes, exact title/ISBN hit, missing-title `not_in_catalog` alternatives, popular, categories, detail, similar, and the three web pages. Verify web HTML/JS/env contain no `OPENCODE_API_KEY`.
7. **Rollback:** redeploy the previous image tag; the LanceDB volume is compatible as long as the embedding model, dimensions, schema, and templates match. If those changed, deploy a new volume and let the entrypoint rebuild, or run `bun run embed` with the matching configuration.

### Key handling and operational notes

- Keep `.env` gitignored and excluded from Docker build contexts. Use the hosting platform's secret manager or environment configuration in production.
- The key is used server-side by the API for query embeddings and first-time index builds; rotating it only requires updating the API environment and restarting the API (existing vectors remain valid for the same model/templates).
- The API has no authentication in the MVP. Do not expose port 3001 publicly without a private network, gateway, or rate limiting; the UI only needs the web service public.
- There is no admin write path in the API; catalog/index changes happen through the documented ingestion/embedding commands and a redeploy.
- Keep the snapshot and evaluation contracts immutable unless a spec change is approved; the evaluation report at `eval/reports/latest.md` is the reproducibility record.

## 3. Troubleshooting

| Symptom | Check / fix |
|---|---|
| Compose says `OPENCODE_API_KEY is required` | Set `OPENCODE_API_KEY` in `.env` or the environment before `docker compose up`. |
| API logs `OPENCODE_API_KEY is required to start the API` | Pass the server-side key to the API service only; blank/whitespace keys are rejected. |
| First API start is slow | Fresh volume builds embeddings for all 2,000 works via OpenCode Go; wait for the health check/start period. Later starts reuse the volume and are fast. |
| API exits during index build | Check provider connectivity/key, API logs (they redact the key), and free disk space on the volume. The entrypoint does not start the API on build failure. |
| Web returns errors / cannot load books | Confirm API is healthy and `API_BASE_URL` resolves from inside the web container; test `curl` from the web container or host to `/health`. |
| Index/model mismatch or stale index | Rebuild with `bun run embed` using the same model/dimensions/templates, or start a fresh volume (`docker compose down -v`) and let the entrypoint rebuild. |
| `LanceDB index not found` when running locally | Run `bun run embed` with `OPENCODE_API_KEY` set to create `.data/lancedb` from `data/catalog/books.json`. |
| Need to reclaim disk / reset local state | `docker compose down` keeps the named volume; `docker compose down -v` removes it and the next start rebuilds from the snapshot. |

## 4. Deployment status and handoff (2026-12-17)

**Local deployment readiness: verified.** Clean-volume Docker Compose startup, persisted-volume reuse, health checks, secret isolation, and live API/web smoke checks pass; see [docs/verification.md](verification.md) for command evidence and the spec §19 criterion-by-criterion record.

**Public URL: not live yet — owner credential/hosting gap.** No hosting account or provider credentials/access were supplied in the deployment environment (no provider token/config was present), and a hosting provider has not yet been selected/approved by the owner. The local `OPENCODE_API_KEY` was used only to verify embedding/index builds and must be added separately as the hosted API service's server-side secret.

### Handoff checklist for the owner

1. Create or approve a free/low-cost hosting account that supports two services/containers and a persistent volume (or a VM running Docker Compose), and provide the deployment access/secrets out of band. Never commit them or paste them into tracked files.
2. Configure the API service with the server-side `OPENCODE_API_KEY` secret, a persistent volume at `/app/.data/lancedb`, and the env from §2. Configure the web service with `API_BASE_URL` pointing at the internal API URL; do not give the web service the embedding key.
3. Build/push or deploy the repository images (`apps/api/Dockerfile`, `apps/web/Dockerfile` with repo root build context) and start the API first. On a fresh volume, wait for the entrypoint to finish embedding the 2,000 committed works; on later starts it should log `Reusing existing LanceDB index`.
4. Expose only the web service publicly with TLS. Keep the API on the internal network (it has no authentication in the MVP).
5. Run the smoke checks in §1 against the public URL (health, all search modes, exact title/ISBN, missing-title alternatives, popular, categories, detail, similar, and all three pages), confirm no secret appears in web responses/env/logs, and record the public URL + clean-browser verification in `docs/verification.md`.
6. If hosting credentials remain unavailable, this handoff is the deployment-ready deliverable; the external gap (live public URL) is explicitly recorded here and in `docs/verification.md`.
