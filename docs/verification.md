# Final Verification (Task 34)

**Date:** 2026-12-17  
**Environment:** Linux x64; Bun `1.4.5`; Node `v26.14.0` (local); Docker `29.10.1` (rootless) with Docker Compose `v5.8.1`; Next.js `16.4.6`; catalog snapshot 2,000 works; embedding model `qwen3-embedding-8b` (4096 dimensions, `doc-v1`/`query-v1`).  
**Scope:** Spec §19 success criteria 1–13, commands in spec §14, clean Docker Compose smoke, secret isolation, and deployment readiness/handoff.  
**Secret handling:** `OPENCODE_API_KEY` was read from the untracked local `.env` for verification and is never echoed in this or any tracked file.

## 1. Commands Run

| Check | Command | Result |
|---|---|---|
| Unit/integration/API/eval tests | `bun test` | **PASS** — 308 pass, 0 fail, 2049 assertions across 31 files |
| Type checking | `bun run typecheck` | **PASS** — root `tsc --noEmit` plus `web`, `api`, `schemas`, `embeddings`, `ingestion`, `engine` |
| Linting | `bun run lint` | **PASS** — `eslint .` clean |
| Production build | `bun run build` | **PASS** — API bundle + Next.js production build (`/`, `/search`, `/books/[id]`) |
| Snapshot validation | `bun run validate:snapshot` | **PASS** (`ok: true`, `errors: []`) — 2,000 works, 2,000 unique IDs, 0 duplicate IDs, 15 categories 133–134 each, quota within target, 0 missing required/provenance fields. Warnings only: 5 duplicate normalized title+author groups and 49 shared ISBN keys, which are conflict-protected and kept separate under dedupe rules. |
| Embedding verification | `bun run verify:embeddings` | **PASS** (`ok: true`, `failures: []`) — 2,000 stored rows/snapshot works/embedded works; model/template metadata checks pass; self-query top similarity `1.0`; FTS query returns expected top work |
| Evaluation | `bun run eval` | **PASS** — exit 0; 8/8 threshold checks; reports regenerated at `eval/reports/latest.json` and `latest.md` |
| Clean Docker Compose | `docker compose down -v && docker compose up --build -d --wait` | **PASS** — fresh volume built LanceDB (`embedded: 2000`), API and web both healthy |
| Docker volume reuse | `docker compose restart api` | **PASS** — logs `Reusing existing LanceDB index at /app/.data/lancedb.` |
| Missing-key fail-fast | `docker run --rm -e OPENCODE_API_KEY= semantic-books-api:latest` | **PASS** — exit 1 with `[entrypoint] ERROR: OPENCODE_API_KEY is required to start the API...` |
| Docker/API/web smoke | 27-check Bun smoke script (below) | **PASS** — 27/27 checks |
| Secret isolation | env/file/log/response/image scans | **PASS** — see §4 |

### Docker smoke checks (27/27 passed)

- API: `/health` → `200 {status:"ok"}`; `/api/categories` → 15 categories; `/api/books/popular?limit=5` → `basis: "bayesian_rating"`, 5 items.
- Search: `auto` query (`memory`) → `retrievalMode: "hybrid"`, semantic similarity present; `lexical` query → all `similarity: null`.
- Exact lookups: `The Hobbit` and ISBN `9780618150823` → `exactMatch.status: "matched"`, first result `ol-OL27482W`, similarity `null`.
- Missing title: `zzzz no such book` → `exactMatch.status: "not_in_catalog"` with 5 labeled alternatives.
- Detail: `ol-OL27482W` → `200`, title `The Hobbit`, editions + provenance + Open Library source; unknown ID → `404` error envelope.
- Similar: `ol-OL27482W/similar?limit=5` → 5 unique results, source excluded, numeric similarities; `category=poetry` filter respected.
- Filters + pagination: `category=poetry&page=2&limit=5` in `auto`, `lexical`, and `semantic` modes → 200, page 2, 5 poetry results each.
- Web pages: `/` (home), `/search?q=The+Hobbit` (contains **Exact match found**), `/search?q=zzzz+no+such+book` (contains **Not in catalog** and **Alternatives**), `/search?category=poetry&page=2`, `/books/ol-OL27482W` (contains **The Hobbit** and the non-probability similarity explanation), `/search?q=memory&mode=semantic` (shows decimal similarity). Home page static assets: 10/10 returned 200.

### Evaluation results (latest verification run)

Report: [eval/reports/latest.md](../eval/reports/latest.md) — **Status: PASS**, generated `2026-12-17T16:11:23.370Z`.

| Mode | Precision@10 | Recall@20 | NDCG@10 | MRR |
|---|---:|---:|---:|---:|
| Lexical | 0.182 | 0.600 | 0.407 | 0.562 |
| Semantic | 0.280 | 0.854 | 0.647 | 0.772 |
| Hybrid | 0.283 | 0.813 | 0.659 | 0.768 |

- Hybrid NDCG@10 gain over lexical: **0.251** (threshold ≥ 0.10); hybrid ≥ semantic (0.659 vs 0.647).
- Semantic contribution: semantic beats lexical on 50 queries; semantic+hybrid win on 47 queries.
- Exact lookup top-1 accuracy: title **6/6**, ISBN **9/9**, combined **15/15** (1.000).
- Author lookups: **5/5**.
- Similar books: 10 seeds, 497 results, **0 duplicate editions**, **0 source-work leaks**.
- Manual false-positive review completed and recorded (`eval/manual-review.json`, report section); frozen evaluation set remains revision 1 and was not weakened.
- Reproducibility note: consecutive runs showed small decimal variations in semantic/hybrid discovery metrics (e.g. semantic NDCG@10 0.6463–0.6469; hybrid NDCG@10 0.6582–0.6588), consistent with provider/near-tie ordering variance. Exact/author/similar metrics and all threshold passes were stable. The committed report reflects the final verification run.

## 2. Spec §19 Success Criteria

| # | Criterion | Status | Evidence |
|---:|---|---|---|
| 1 | At least 2,000 unique validated works in committed snapshot meeting category floor/cap (or documented shortfalls) | **PASS** | `validate:snapshot`: `ok:true`, 2,000 works/unique IDs, 0 duplicate IDs, 15 categories at 133–134 each (max share 6.7% ≤ 12%, floor 100, no shortfalls); required fields and provenance missing counts 0; manifest checksum verified. Conflict-protected duplicate title/author (5) and shared ISBN (49) warnings are not duplicate work IDs and remain separate per dedupe rules. |
| 2 | Every eligible work has a stored embedding with model/dimension/input-version metadata | **PASS** | `verify:embeddings`: 2,000/2,000 rows embedded, failures `[]`; manifest records `qwen3-embedding-8b`, 4096 dimensions, `doc-v1`/`query-v1`, consecutive `embed` run skips all 2,000 unchanged works (zero provider calls); FTS + vector self-similarity `1.0` verified. |
| 3 | Auto search returns exact title and ISBN matches first and hybrid results otherwise | **PASS** | Evaluation exact title 6/6 and ISBN 9/9; Docker smoke: `The Hobbit` and `9780618150823` matched first (`ol-OL27482W`, similarity `null`), general `memory` query used `hybrid` retrieval with similarity; API/engine tests cover all modes. |
| 4 | Missing exact title returns `not_in_catalog` with clearly labeled alternatives | **PASS** | Docker smoke: `q=zzzz no such book` → `exactMatch.status:"not_in_catalog"`, 5 alternatives; web search HTML contains **Not in catalog** and **Alternatives**; missing-title/exact-tier tests pass; report/UI verification log records the state. |
| 5 | Filters and pagination work across all search modes and similar-book results | **PASS** | Docker smoke: `category=poetry&page=2&limit=5` in `auto`/`lexical`/`semantic` returned page 2 with 5 poetry results; similar `category=poetry` filter returned 5 poetry results; API/engine filter+pagination tests pass. |
| 6 | Similar-book results exclude source work and contain zero duplicate editions | **PASS** | Evaluation: 10 seeds/497 results, 0 duplicate editions, 0 source leaks; Docker smoke similar for `ol-OL27482W` returned 5 unique IDs excluding source; similar tests pass. |
| 7 | Popular books show Bayesian-weighted results labeled rating-based (or labeled fallback) | **PASS** | Docker smoke `/api/books/popular?limit=5` → `basis:"bayesian_rating"` with 5 ordered items; home page renders label **“Popular by reader ratings.”**; popularity tests cover threshold/fallback; UI verification log records rating-based labeling. |
| 8 | Similarity scores correct per tests, displayed as decimals with non-probability explanation, never shown for lexical/exact-only results | **PASS** | `verify:embeddings` self-similarity `1.0` and distance→similarity checks pass; Docker smoke lexical/exact results all have `similarity:null`, hybrid has numeric similarity; web semantic page shows decimal `0.xx` with **Model similarity** and detail page carries **“It is not a probability or a match percentage.”**; dedupe/similarity tests and UI verification log. |
| 9 | Evaluation passes §10.3 thresholds and reports are committed | **PASS** | `bun run eval` exit 0 with 8/8 PASS checks; `eval/reports/latest.json` + `latest.md` regenerated for final run; frozen set revision 1 unchanged; manual review complete; known failures documented. |
| 10 | Home, search, and detail pages meet design, responsive, state, and accessibility requirements | **PASS** | Recorded in [docs/ui/verification.md](ui/verification.md) (Task 28): axe-core 0 serious/critical violations on home/search/detail/not-found at 320 px and 1440 px; keyboard/focus/mobile-drawer checks; loading/empty/error/404 states; 320/768/1024/1440 layouts; contrast tokens; similarity copy. Final Docker smoke verified SSR HTML for all three pages and 10/10 static assets. Known limits: no live screen reader, no Firefox/Safari run, no physical touch device; owner visual review pending. |
| 11 | `bun test`, typecheck, lint, and build pass | **PASS** | All four commands passed in §1 (308 tests pass; zero type/lint errors; API + web build succeeded). |
| 12 | Project runs via Docker Compose with documented instructions; evaluation, ingestion, and embedding commands documented and reproducible | **PASS** | Clean-volume `docker compose down -v && up --build -d --wait` built 2,000 embeddings automatically and reached both services healthy; restart reused volume; 27/27 smoke checks; README + [docs/deployment.md](deployment.md) + [docs/data-sources.md](data-sources.md) document commands/config; clean-copy simulation in Task 33 verified `bun install`, `validate:snapshot`, `embed`, `verify:embeddings`, `eval`, `dev`, tests/typecheck/lint/build, and doc links. |
| 13 | Public URL live with owner credentials; otherwise deployment readiness/walkthrough complete and gap recorded | **PASS (handoff)** | No hosting account or provider credentials/access were supplied and no provider token/config exists in the environment; public URL is **not live**. Deployment handoff, requirements, env/volume contract, smoke checklist, and external gap are recorded in [docs/deployment.md](deployment.md) §2 and §4 and §3 below. Local Compose/secret-isolation verification is complete. |

## 3. Deployment Status and External Gap

**Local deployment readiness:** complete. Both Docker images build from the repository root, clean-volume startup builds and persists LanceDB in the named volume, restart reuses it, health checks pass, web reaches the API, and the key remains server-side only.

**Public deployment:** not performed — **external gap: owner hosting account/credentials and provider selection are unavailable.**

- No hosting provider token, deploy configuration, or account access was present in the environment; the only provided credential was the local server-side `OPENCODE_API_KEY` used to verify embedding/index builds and API/evaluation behavior.
- Per spec §12.2, the owner creates the hosting account, supplies the server-side secret, and provides access; a provider must be chosen/approved at deployment time (free/low-cost, supporting two services/containers and a persistent volume or writable startup disk).
- Handoff checklist, environment/volume requirements, startup/rollback steps, and post-deploy smoke commands are in [docs/deployment.md](deployment.md) §2 and §4. Once the owner supplies hosting access/secret: deploy API first on a fresh volume, wait for healthy + index build/reuse, deploy web pointing at internal API, expose only web over TLS, run public smoke checks, and append the live URL plus clean-browser verification here.

## 4. Security and Secret Verification

| Check | Result |
|---|---|
| Web container environment (`docker inspect`) | No `OPENCODE_API_KEY` present |
| Web image/container files (`grep` over `/app` with secret scan) | Clean — key not present in standalone server or public assets |
| Container logs (`docker compose logs`) | Clean — key absent; entrypoint/provider errors redact secrets |
| Web HTML responses (home/search/detail/filtered/missing/semantic) | Clean — no secret or secret env name |
| Image metadata (`docker image inspect` for API and web) | Clean — key not baked into image env/config |
| API image filesystem | No `/app/.env` and no baked `.data/lancedb/books.lance`; index built at runtime into volume |
| API missing-key behavior | Exit 1 with clear `OPENCODE_API_KEY is required` log |
| Docs/README/.env.example | No secret values (`.env.example` contains an empty placeholder) |

## 5. Remaining Owner/Manual Items

- **Owner visual review:** Checkpoint K/K visual review and owner acceptance of README/docs remain human review items (UI functional/accessibility verification was already recorded in `docs/ui/verification.md`).
- **Owner hosting action:** create/approve hosting, supply access + server-side secret, and run the public deployment handoff in `docs/deployment.md` §4. The live public URL is the only external criterion still pending credentials.
- **Manual UI limits previously recorded:** no live screen-reader session (semantics checked via axe-core/DOM/ARIA), no Firefox/Safari manual cross-browser check (Chromium used), no physical touch device test (Chromium 320 px responsive check used).
- No local functional, evaluation, build, or Docker Compose blockers remain.
