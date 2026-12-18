# Semantic Books

An open-source, English-language book discovery app for readers: describe what you want in natural language, look up an exact title or ISBN, filter by category/author/year/rating, and open a book detail page with provenance, editions, and similar books.

The project is a Bun workspace monorepo with a Hono API, a Next.js App Router frontend, LanceDB vector + BM25 hybrid retrieval, a Qwen3-Embedding-8B embedding pipeline via OpenCode Go, and a committed evaluation harness that proves hybrid search beats keyword-only search.

## Stack and architecture

- **Runtime:** Bun `1.4.5` workspace; strict TypeScript.
- **Web:** Next.js `16.4.6` App Router, React 19, Tailwind CSS 4, shadcn/Base UI primitives (editorial/library visual direction).
- **API:** Hono API on Bun (`/health`, `/api/books/*`, `/api/categories`), Zod validation at boundaries.
- **Retrieval:** exact normalized title/ISBN tier, LanceDB cosine vector search + BM25 full-text search (top 50 each), Reciprocal Rank Fusion (k = 60), filter-aware queries, lexical author/publisher boosts, rating-only tie-breakers.
- **Embeddings:** `qwen3-embedding-8b` through OpenCode Go, 4096-dimensional L2-normalized vectors, versioned document/query templates, idempotent batch build.
- **Data:** ~2,000-work catalog snapshot from Open Library (Google Books enrichment supported; current snapshot records an aborted enrichment run), committed with provenance, licensing/attribution, and manifest.

### Boundaries

```text
apps/
  web/                 Next.js App Router: /, /search, /books/[id]
                       talks to the API only; imports shared schemas only
  api/                 Hono route contracts, validation, error mapping
                       composes engine + embeddings + schemas
packages/
  schemas/             Zod request/response/domain contracts (Work, Edition, Provenance...)
  embeddings/          EmbeddingProvider interface, OpenCode Go adapter, versioned templates
  ingestion/           source clients, normalize/taxonomy/eligibility/dedupe, snapshot + manifest
  engine/              LanceDB repository, schema/index build, exact tier, hybrid RRF, filters,
                       similar books, Bayesian popularity, pagination
data/catalog/          committed books.json, manifest.json, embedding-manifest.json
eval/                  frozen eval set, runner, metrics/reports, manual review
docs/                  intent, spec, spike findings, UI contract/verification, data/deployment docs
scripts/               embed CLI, snapshot/embedding verification, Docker entrypoint
```

Dependency direction: `schemas` is shared by everything; `engine` depends on `schemas` and LanceDB; `api` composes `engine` + `embeddings`; `web` imports `schemas` and talks only to the API — it never imports engine/embedding/server-side code. `OPENCODE_API_KEY` is server-side only (API, index build, evaluation, ingestion scripts); the web app only receives `API_BASE_URL`.

## Quick start from a fresh clone

Prerequisites: [Bun](https://bun.sh) `1.4.5+` (the runtime verified for LanceDB native modules; Node fallback details are in [docs/spikes/compatibility.md](docs/spikes/compatibility.md)), plus Docker with Compose v2 if using the container flow. You need an `OPENCODE_API_KEY` from the owner's OpenCode Go subscription.

```bash
# 1. Install workspace dependencies
bun install

# 2. Configure the server-side secret (never commit .env)
cp .env.example .env
# edit .env and set OPENCODE_API_KEY=...

# 3. Build the LanceDB index from the committed snapshot
#    (writes .data/lancedb and data/catalog/embedding-manifest.json)
bun run embed

# 4. Run API + web for development
bun run dev
# web: http://localhost:3000    API: http://localhost:3001 (health: /health)

# 5. Run the reproducible evaluation against the built index
bun run eval

# 6. Or run the complete stack in Docker Compose
docker compose up --build
```

`bun run embed` is idempotent: rerunning with unchanged snapshot/model/templates makes zero provider calls. `bun run eval` exits non-zero if any evaluation threshold fails and writes `eval/reports/latest.json` and `eval/reports/latest.md`. Docker Compose builds the index on a fresh named volume automatically using the same committed snapshot and reuses it on restart; see [docs/deployment.md](docs/deployment.md).

## Commands

| Command | Purpose |
|---|---|
| `bun install` | Install workspace dependencies. |
| `bun run dev` | Start API (`:3001`) and web (`:3000`) in development. |
| `bun run build` | Build API bundle and production Next.js web app. |
| `bun run start` | Start the production Next.js web app (API is run separately, e.g. `bun apps/api/src/index.ts`). |
| `bun run embed` | Build/update LanceDB rows + FTS index from `data/catalog/books.json` with OpenCode Go embeddings; skips unchanged works. Optional flags: `--snapshot`, `--db-path`, `--batch-size`. |
| `bun run verify:embeddings` | Verify stored vectors, metadata, norms, similarity semantics, and FTS against the snapshot/manifest. |
| `bun run validate:snapshot` | Validate the committed catalog snapshot, quotas, required fields, and manifest consistency. |
| `bun run ingest` | Re-run the ingestion pipeline. Flags: `--mode live\|cache\|fixture`, `--fixture`, `--cache-dir`, `--out-dir`, `--timestamp`, `--dry-run`. |
| `bun run eval` | Evaluate lexical/semantic/hybrid retrieval, exact/author/similar checks, and thresholds against `.data/lancedb`; writes reports under `eval/reports/`. Flags: `--eval-set`, `--db-path`, `--reports-dir`, `--manual-review`. |
| `bun test` | Run all unit, integration, API contract, and eval tests. |
| `bun run typecheck` | Type-check the root and all workspace packages/apps. |
| `bun run lint` | Run ESLint over the repository. |
| `bun run format` | Format TypeScript/TSX files with Prettier. |
| `docker compose up --build` | Build and run API + web locally with a persisted LanceDB volume. |

## Environment variables

Copy `.env.example` to `.env` for local development; Bun loads `.env` automatically, and Compose uses it for `${OPENCODE_API_KEY}` substitution. `.env` is gitignored and excluded from Docker build contexts.

| Variable | Required | Default | Used by | Notes |
|---|---|---|---|---|
| `OPENCODE_API_KEY` | Yes for embed/API/eval | — | API, `scripts/embed.ts`, `eval/run.ts`, embedding probes, Compose API service | Server-side secret only. Missing/blank fails fast in Docker entrypoint and provider setup. Never expose to web or commit. |
| `OPENCODE_EMBEDDINGS_URL` | No | `https://opencode.ai/inference/go/openai/v1/embeddings` | embeddings adapter, API, embed/eval/ingestion probes | Optional provider endpoint configuration. |
| `OPENCODE_EMBEDDING_MODEL` | No | `qwen3-embedding-8b` | embeddings adapter, API, embed/eval | Changing it is a spec change and requires a matching index rebuild. |
| `OPENCODE_EMBEDDING_DIMENSIONS` | No | `4096` | embeddings adapter, API, embed/eval | Positive integer; must match stored vectors. |
| `API_BASE_URL` | No | `http://localhost:3001` | web server-side API client | Public config, not a secret; Compose sets `http://api:3001`. |
| `PORT` | No | `3001` (API), `3000` (web) | API / Next standalone server | Listening port. |
| `API_HOST` | No | `0.0.0.0` | API | Bind hostname. |
| `LANCEDB_PATH` | No | `.data/lancedb` | API, Docker entrypoint | Path to LanceDB storage; in Compose this is `/app/.data/lancedb` on the named volume. |
| `SNAPSHOT_PATH` | No | `data/catalog/books.json` | Docker entrypoint | Snapshot used when the volume has no index yet. |
| `NEXT_TELEMETRY_DISABLED` | No | set to `1` in web Dockerfile | Next.js | Disables telemetry during build/runtime in containers. |

## Reproducing the pipeline

### Catalog snapshot (optional)

The cleaned snapshot and manifests are committed under `data/catalog/`, so a fresh clone does **not** need to fetch source data to run the app. To regenerate or inspect the acquisition pipeline:

```bash
bun run validate:snapshot
bun run ingest --mode live          # fetch/cache documented Open Library + Google Books APIs
bun run ingest --mode cache         # replay from .cache/raw only (no network)
bun run ingest --mode fixture --fixture <file.json> --dry-run
```

Live ingestion uses only documented JSON APIs (no HTML scraping), caches raw responses under gitignored `.cache/raw/`, rate-limits/retries requests, normalizes and deduplicates records, rejects ineligible works with reasons, and writes `books.json` + `manifest.json` atomically. The manifest records counts, category coverage, rejection details, provenance/licensing, and checksums. See [docs/data-sources.md](docs/data-sources.md).

### Embeddings and LanceDB

```bash
bun run embed
bun run verify:embeddings
```

`bun run embed` reads `data/catalog/books.json`, renders the versioned document template, skips rows whose embedding input hash/model/template/dimensions are unchanged, embeds in batches via OpenCode Go, writes rows + FTS index into `.data/lancedb` (gitignored), and updates `data/catalog/embedding-manifest.json`. Missing key/provider failures abort clearly without starting the API on a half-built index; existing rows for unchanged works are preserved.

### Evaluation

```bash
bun run eval
```

The frozen evaluation set (`eval/eval-set.json`, revision 1) covers 60 graded discovery queries across all 15 categories/cross-category/missing-book alternatives, 15 exact title/ISBN lookups, 5 author lookups, and 10 similar-book seeds. The runner evaluates lexical-only, semantic-only, and hybrid modes against the built index using OpenCode Go query embeddings (cached per run), checks all pass thresholds, and writes `eval/reports/latest.json` + `latest.md`. It exits non-zero when any threshold fails and never depends on frontend code.

## Evaluation results summary

Current committed report ([eval/reports/latest.md](eval/reports/latest.md)): **PASS** (generated 2026-12-17).

| Mode | Precision@10 | Recall@20 | NDCG@10 | MRR |
|---|---:|---:|---:|---:|
| Lexical | 0.182 | 0.600 | 0.407 | 0.562 |
| Semantic | 0.280 | 0.854 | 0.647 | 0.772 |
| Hybrid | 0.283 | 0.813 | 0.659 | 0.768 |

- Hybrid NDCG@10 **0.659** vs lexical **0.407** — a **+0.251** gain (threshold ≥ +0.10), and hybrid is not below semantic-only (0.647).
- Semantic retrieval contributes: semantic beats lexical on 50 queries; semantic+hybrid win on 47 queries.
- Exact top-1 accuracy: title **6/6**, ISBN **9/9**, combined **15/15** (100%); author lookups **5/5**.
- Similar books: 10 seeds, 497 results checked, **0 duplicate editions**, **0 source-work leaks**.
- Manual false-positive review completed; known failures and limitations (e.g., broad concept queries ranking general nonfiction, sparse analogues for some missing-book alternatives) are documented in the report and `eval/manual-review.json`. The frozen evaluation set was not weakened.

## API and pages

| Route | Purpose |
|---|---|
| `GET /health` | Liveness check returning `{ "status": "ok" }`. |
| `GET /api/books/search` | Unified search: `q` (optional with filters), `mode=auto\|lexical\|semantic`, repeated/comma `category`, `author`, `yearFrom`, `yearTo`, `minRating`, `maxRating`, `page`, `limit` (1–50). Returns `retrievalMode`, `exactMatch` status (`matched`, `not_in_catalog`, `excluded_by_filters`), results with `similarity` (decimal or `null`), `matchTypes`, filters, pagination. |
| `GET /api/books/:id` | Work detail with editions, provenance, source/licensing fields, or `404`. |
| `GET /api/books/:id/similar` | Semantic neighbors excluding the source work; supports filters + pagination; `404` for unknown id. |
| `GET /api/books/popular` | Bayesian-weighted rating-based ordered books with `basis` (`bayesian_rating` or `most_rated_fallback`); supports `limit` and `category`. |
| `GET /api/categories` | The 15 taxonomy categories with counts. |

Errors use a shared `{ "error": { "code", "message", "details?" } }` envelope; invalid input returns `400`, upstream embedding failures map to `502` retryable errors.

Web pages: `/` (editorial search-first home with examples/categories/popular), `/search` (URL-driven results with exact/missing/filtered notices, filters, mobile drawer, pagination, loading/error/empty states), `/books/[id]` (full metadata, cover fallback, provenance, editions, similar books, 404/loading/error states). Similarity is shown only for semantic/hybrid results as a decimal model score with an explicit non-probability explanation.

## Data sources, licensing, and attribution

- **Open Library** is the canonical source (identity, titles, authors, subjects, ISBNs, editions, publication metadata, covers). Source terms/attribution: Open Library / Internet Archive; see https://openlibrary.org/developers/api and https://openlibrary.org/developers/licensing.
- **Google Books** enrichment is supported through the documented Volumes API; metadata is subject to Google Books Terms of Service (https://developers.google.com/books/terms). The current snapshot's enrichment aborted after one upstream failure, so all 2,000 committed works are Open Library-sourced and the manifest records this honestly.
- Every work retains source URL, license, attribution, and field-level provenance; cover image binaries/full text are not stored. Raw API caches and LanceDB files are gitignored.

Full details, snapshot statistics, and compliance notes: [docs/data-sources.md](docs/data-sources.md).

## Docker and deployment

Local containers:

```bash
cp .env.example .env   # set OPENCODE_API_KEY
docker compose up --build
```

Compose starts API + web, mounts the named `lancedb-data` volume at `/app/.data/lancedb`, builds LanceDB from the committed snapshot on a fresh volume via `scripts/docker-entrypoint.sh`, reuses it on restart, and waits on health checks. The API entrypoint fails fast with a clear log when the key is missing; the key is server-side only and never baked into images or web assets. Public deployment requirements (owner-supplied hosting account and `OPENCODE_API_KEY`, container/volume needs, env configuration, smoke checks, rollback) are documented in [docs/deployment.md](docs/deployment.md).

## Project structure

```text
apps/api/               Hono API (Dockerfile, src/routes, context, errors)
apps/web/               Next.js App Router UI (Dockerfile, app/, components/, lib/)
packages/schemas/       shared Zod schemas + inferred types
packages/embeddings/    provider interface, OpenCode Go adapter, templates, batch embedding
packages/ingestion/     source clients, normalize/taxonomy/eligibility/dedupe, orchestrator, manifest
packages/engine/        LanceDB repository, index build, exact tier, hybrid RRF, similar/popular, search
data/catalog/           committed books.json, manifest.json, embedding-manifest.json
eval/                   eval-set.json, manual-review.json, runner/metrics/report + committed reports
scripts/                embed CLI, verify-embeddings, validate-snapshot, spikes, docker-entrypoint
docs/                   intent, spec, spike compatibility, UI design/verification, data sources, deployment
```

## Quality checks and troubleshooting

```bash
bun test
bun run typecheck
bun run lint
bun run build
bun run eval
docker compose up --build
```

Common issues:

- **`OPENCODE_API_KEY is required`** — set the server-side key in `.env` (or container/secret environment). The key is never printed or committed.
- **`LanceDB index not found`** — run `bun run embed` (with key) to build `.data/lancedb` from the committed snapshot; in Docker the entrypoint does this automatically on an empty volume.
- **Fresh Docker volume is slow on first start** — it embeds all 2,000 works; subsequent starts reuse `lancedb-data`. `docker compose down -v` resets and rebuilds.
- **Web cannot load data** — confirm API `/health` and `API_BASE_URL` (`http://api:3001` in Compose; `http://localhost:3001` locally).
- **Provider/upstream failure** — API maps embedding errors to `502` with a retryable flag; check key, endpoint, and network. Logs redact secrets.
- **Node fallback** — the stack was verified under Bun; if a future Bun/LanceDB regression occurs, the compatibility probe and Node fallback decision process are recorded in [docs/spikes/compatibility.md](docs/spikes/compatibility.md).

## Documentation

- [Intent](docs/intent/book-discovery-mvp.md) and [Technical spec](docs/spec/book-discovery-mvp.md)
- [Compatibility spikes](docs/spikes/compatibility.md)
- [UI design contract](docs/ui/design-contract.md) and [UI verification log](docs/ui/verification.md)
- [Data sources, provenance, licensing](docs/data-sources.md)
- [Deployment guide](docs/deployment.md)
- [Evaluation report](eval/reports/latest.md) and [evaluation set](eval/eval-set.json)
- [Task plan](tasks/plan.md)
