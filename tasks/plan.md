# Implementation Plan: Book Discovery & Recommendation Engine (MVP)

Source spec: [docs/spec/book-discovery-mvp.md](../docs/spec/book-discovery-mvp.md)  
Source intent: [docs/intent/book-discovery-mvp.md](../docs/intent/book-discovery-mvp.md)  
Task list: [tasks/todo.md](./todo.md)

## Overview

Build the approved MVP as a Bun workspace monorepo: an ingestion pipeline that produces a committed ~2,000-work catalog snapshot from Open Library plus Google Books, a Qwen3-Embedding-8B embedding/index build via OpenCode Go, a framework-independent retrieval engine with exact-title/ISBN priority and RRF hybrid search, a Hono API, and a three-page editorial Next.js interface. Retrieval quality is proven by a committed evaluation harness with explicit pass thresholds. Delivery ends with Docker Compose, documentation, and a public deployment using owner-supplied hosting credentials.

## Architecture Decisions

- **Bun workspace monorepo.** `apps/web` (Next.js), `apps/api` (Hono), and packages `schemas`, `embeddings`, `ingestion`, `engine`. The web app imports shared schemas only; it never imports the engine or provider SDKs.
- **One work = one record = one embedding.** Editions and provenance live as metadata on the work.
- **Data split.** Cleaned catalog snapshot, manifests, and evaluation set are committed. Raw API responses, vectors, and LanceDB storage are generated.
- **Embedding provider behind an interface.** `qwen3-embedding-8b` via OpenCode Go, 4096 dimensions, L2-normalized vectors, cosine metric, versioned document/query templates.
- **Retrieval.** Exact title/ISBN tier first in auto/lexical modes; otherwise LanceDB vector + BM25 candidates (top 50 each) fused by RRF (k=60). Filters are applied before retrieval. Author/publisher matches are boosted within the lexical list. Ratings only break ties.
- **Similarity semantics.** Cosine similarity returned as a decimal, `null` for non-semantic hits, with the distance-to-similarity conversion verified by tests.
- **Compatibility first.** The high-risk unknowns (OpenCode Go embeddings, LanceDB native vector + FTS under Bun, Next/Hono workspace build) are proven before feature work. If LanceDB fails on Bun, the API/scripts run on Node inside the container; the architecture stays the same.
- **Spec is the source of truth.** Any change to model, template, data model, dedupe rules, or evaluation thresholds is a spec change and requires owner approval.
- **One unified search API.** `GET /api/books/search` with URL-addressable filters, mode, and page.

## Dependency Graph

```text
Compatibility spikes (1-2)
        │
        ▼
Workspace + schemas (3-5)
        │
        ├──► Ingestion: clients → normalize → dedupe → orchestrator → real snapshot (6-10)
        │                                                        │
        │                                                        ▼
        └────────────────────────────► Embeddings + LanceDB build (11-14)
                                                                 │
                                                                 ▼
                                        Retrieval engine → Hono API (15-20)
                                                                 │
                    ┌────────────────────────────────────────────┤
                    ▼                                            ▼
             UI (21-28)                                  Evaluation (29-31)
                    │                                            │
                    └──────────────────┬─────────────────────────┘
                                       ▼
                         Docker, docs, verification, deploy (32-34)
```

Data/evaluation work can begin once the snapshot exists; frontend can begin once API contracts are implemented. Within the UI, foundation and shared components precede pages.

## Task List

### Phase 0 — Compatibility Gates
- [x] **Task 1:** Verify OpenCode Go embedding access and record adapter facts
- [x] **Task 2:** Verify LanceDB vector + FTS and Next/Hono workspace under Bun
- [ ] **Checkpoint A (Tasks 1–2):** Go/no-go stack facts recorded; no unresolved compatibility blocker

### Phase 1 — Foundation
- [x] **Task 3:** Establish Bun workspace root and Hono API skeleton
- [x] **Task 4:** Move the Next.js scaffold into `apps/web` and keep builds working
- [x] **Task 5:** Define shared Zod schemas for works, search requests/responses, and errors
- [x] **Checkpoint B (Tasks 3–5):** Install, test, typecheck, lint, and build pass; `/health` responds

### Phase 2 — Data Acquisition
- [x] **Task 6:** Implement cached, rate-limited Open Library and Google Books clients
- [x] **Task 7:** Implement normalization, taxonomy mapping, and eligibility rules
- [x] **Task 8:** Implement dedupe, edition grouping, and deterministic work IDs
- [x] **Checkpoint C (Tasks 6–8):** Source, normalization, and dedupe unit tests pass

- [x] **Task 9:** Implement ingestion orchestrator, snapshot writer, manifest, and CLI
- [x] **Task 10:** Acquire and curate the ~2,000-work snapshot meeting quotas
- [x] **Checkpoint D (Tasks 9–10):** Snapshot and manifest committed; quota/eligibility report reviewed by owner before embedding

### Phase 3 — Embeddings and LanceDB
- [ ] **Task 11:** Implement embedding provider interface, versioned templates, and OpenCode Go adapter
- [ ] **Task 12:** Implement LanceDB schema, repository, and FTS/vector index setup
- [ ] **Task 13:** Implement idempotent batch embedding and index-build CLI
- [ ] **Checkpoint E (Tasks 11–13):** Embedding/index pipeline passes tests with a fake provider; no-op rebuild verified

- [ ] **Task 14:** Build the real embedding index and verify vectors/similarity semantics
- [ ] **Checkpoint F (Task 14):** Every eligible work embedded with version metadata; cosine semantics verified on real data

### Phase 4 — Retrieval Engine and API
- [x] **Task 15:** Implement title/ISBN normalization and filter-aware exact-match tier
- [x] **Task 16:** Implement vector + BM25 retrieval, RRF fusion, lexical boosts, and tie-breaking
- [x] **Task 17:** Implement search orchestration for all modes, pagination, and missing-book states
- [x] **Checkpoint G (Tasks 15–17):** Engine tests pass for exact, lexical, semantic, auto, browse, pagination, and missing-book cases

- [x] **Task 18:** Implement similar-book and Bayesian-popularity services
- [x] **Task 19:** Wire unified search and book-detail API routes with validation
- [x] **Task 20:** Wire similar, popular, and categories routes with upstream error mapping
- [x] **Checkpoint H (Tasks 18–20):** API contract tests pass; curl smoke works for all endpoints; no secrets exposed

### Phase 5 — Frontend
- [x] **Task 21:** Study visual references and write the UI design contract
- [x] **Task 22:** Implement editorial design tokens, typography, and app shell
- [x] **Task 23:** Build shared book card, cover fallback, similarity indicator, and page state components
- [x] **Checkpoint I (Tasks 21–23):** Design contract reviewed; shell and components build and pass accessibility/responsive spot checks

- [x] **Task 24:** Build search-first home page with examples, categories, and popular books
- [x] **Task 25:** Build URL-driven search results page with exact/missing notices and states
- [x] **Task 26:** Build mode selector, filters, mobile drawer, and pagination
- [x] **Checkpoint J (Tasks 24–26):** Search flow works end-to-end from home to filtered/paginated results with shareable URLs

- [x] **Task 27:** Build book detail page with metadata, provenance, editions, and similar books
- [ ] **Task 28:** Complete UI accessibility, responsive, and state verification and fixes
- [ ] **Checkpoint K (Tasks 27–28):** All three pages work at 320/768/1024/1440 px, keyboard/axe checks pass, all states handled; owner review

### Phase 6 — Evaluation
- [ ] **Task 29:** Curate and commit the evaluation set
- [ ] **Task 30:** Implement evaluation metrics and runner
- [ ] **Task 31:** Run baseline comparison, tune within spec, complete false-positive review
- [ ] **Checkpoint L (Tasks 29–31):** `bun run eval` meets all spec thresholds and the report is committed; owner reviews results

### Phase 7 — Delivery
- [ ] **Task 32:** Package API and web with Docker and Compose
- [ ] **Task 33:** Write README, data-source/licensing, and deployment documentation
- [ ] **Task 34:** Run final verification, prepare deployment, and deploy with owner credentials
- [ ] **Checkpoint M (Tasks 32–34):** All success criteria in spec §19 verified; local Docker flow works; public URL live or gap explicitly documented

## Verification Strategy

- Every task ends with focused `bun test` tests where logic exists, plus typecheck/lint/build as relevant.
- Checkpoints verify the integrated system, not only unit tests; the owner reviews at data, UI, evaluation, and delivery gates as noted.
- The evaluation harness must fail (non-zero exit) when thresholds are not met; it is not advisory.
- Manual UI verification covers keyboard navigation, focus order, screen-reader structure, 320/768/1024/1440 px layouts, loading/empty/error states, and similarity labeling.
- Docker verification is a fresh build/start with the committed snapshot and owner-supplied key, not a host-machine-only run.

## Risks and Mitigations

| Risk | Impact | Mitigation |
|---|---|---|
| OpenCode Go does not expose or accept `qwen3-embedding-8b` as expected, or metering differs | High | Task 1 proves access first. If unavailable, switch to another Go embedding model behind the same interface and record the change before evaluation. |
| LanceDB native module or FTS fails under Bun | High | Task 2 tests vector search, FTS, and persistence early. Fallback: run API/scripts on Node in the container, keep LanceDB and architecture. |
| Source terms restrict committing enriched metadata | High | Check terms before Task 10 commits the snapshot; record permitted fields and adjust capture accordingly. |
| Google Books quota/rate limits or sparse Open Library records prevent meeting ~2,000/quota targets | Medium | Cache aggressively, retry/backoff, deterministic sampling, allow documented category shortfalls in manifest; enrich before eligibility rejection. |
| Rating data is sparse, making Popular empty | Medium | Use labeled most-rated fallback specified in spec. |
| Next.js 16 / Tailwind 4 / shadcn scaffold migration breaks | Medium | Task 4 migrates before features; verify build/lint/typecheck at Checkpoint B. Read local Next docs before code. |
| Evaluation misses thresholds after tuning | Medium | Tune only within locked spec levers (templates, depth, lexical fields, boosts); report honestly; do not weaken eval set. |
| No owner hosting account/credentials at deployment time | Medium | Tasks 32–33 leave the project deployment-ready and documented; Task 34 completes live deploy when credentials exist and records the gap otherwise. |
| Scope creep into personalization/trending/accounts | Low | Spec §20 defers them; boundaries require approval for new sources/dependencies/model changes. |

## Parallelization Opportunities

- Tasks 1 and 2 can run in parallel.
- After Task 10, data snapshot work is done; frontend design reference study (Task 21) can run in parallel with engine/API work.
- Evaluation-set curation (Task 29) can start once the catalog snapshot exists (after Task 10), independent of frontend work, but must be frozen before tuning (Task 31).
- Frontend pages (Tasks 24–27) can be built in parallel once Tasks 22–23 and the API contract are stable, but must coordinate on shared components and API client.
- Must stay sequential: embedding index build, engine → API chain, evaluation → tuning → final reports, Docker/docs/deploy.

## Open Questions

None blocking. External dependency: owner-provided hosting account and `OPENCODE_API_KEY` are required at Task 1 (key for spike) and Task 34 (deploy). Spike outcomes may select the already-approved Node fallback for the API runtime.
