# Task List: Book Discovery & Recommendation Engine (MVP)

Plan: [tasks/plan.md](./plan.md)  
Spec: [docs/spec/book-discovery-mvp.md](../docs/spec/book-discovery-mvp.md)  
Legend: `S` = 1–2 files, `M` = 3–5 files. Any task that grows past 5 files or 3 acceptance criteria must be split.

---

## Phase 0 — Compatibility Gates

## Task 1: Verify OpenCode Go embedding access and record adapter facts

**Description:** Prove the owner's Go subscription can call the embeddings endpoint with `qwen3-embedding-8b` at 4096 dimensions before any implementation depends on it. Capture request/response shape, latency, error behavior, and metering notes without exposing the key.

**Acceptance criteria:**
- [x] A probe script embeds both a document-style text and a query-style text and receives 4096-dimensional vectors.
- [x] Results record endpoint, model ID, dimension, response fields, latency, and any quota/metering observation.
- [x] No secret is printed or written to any tracked file; unavailable-model fallback is documented.

**Verification:**
- [x] Run: `bun scripts/spikes/embedding-probe.ts` with `OPENCODE_API_KEY` set.
- [x] Review `docs/spikes/compatibility.md` for the recorded facts.

**Dependencies:** None  
**Files likely touched:** `scripts/spikes/embedding-probe.ts`, `docs/spikes/compatibility.md`  
**Estimated scope:** S

---

## Task 2: Verify LanceDB vector + FTS and Next/Hono workspace under Bun

**Description:** Prove LanceDB can create a persisted table, insert vectors, run cosine vector search, create and query an FTS index, and apply metadata filters under the chosen runtime. Confirm Next.js and Hono can coexist in the planned workspace; record the Node fallback for the API if Bun fails.

**Acceptance criteria:**
- [x] Probe demonstrates vector search, FTS query, metadata filter, and `cosine distance → similarity` ordering under Bun or documents the exact failure.
- [x] If Bun fails, the same probe passes under Node and the fallback is recorded as the required API runtime. (Bun passed; Node fallback not needed, decision recorded.)
- [x] A minimal Next + Hono workspace co-residency check is recorded as pass/fail.

**Verification:**
- [x] Run: `bun scripts/spikes/lancedb-probe.ts` (and `node` on the same probe if fallback is needed).
- [x] Review recorded outputs in `docs/spikes/compatibility.md`.

**Dependencies:** None  
**Files likely touched:** `scripts/spikes/lancedb-probe.ts`, `docs/spikes/compatibility.md`  
**Estimated scope:** S/M

---

## Checkpoint A: After Tasks 1–2

- [x] OpenCode Go embedding access is verified or an approved model fallback is recorded.
- [x] LanceDB vector + FTS runtime is proven; API runtime (Bun or Node) is decided and recorded.
- [x] No unresolved compatibility blocker remains before workspace restructuring.
- [ ] Owner reviews spike findings.

---

## Phase 1 — Foundation

## Task 3: Establish Bun workspace root and Hono API skeleton

**Description:** Convert the root into a Bun workspace with `apps/*` and `packages/*`, a shared strict TypeScript base config, root scripts, and a minimal Hono API that responds on `/health` and has a passing request test.

**Acceptance criteria:**
- [x] `bun install` recognizes workspace packages and root scripts exist for test, typecheck, lint, and build.
- [x] Hono app exports a testable fetch handler; `GET /health` returns `200` JSON.
- [x] API request test passes under `bun test`.

**Verification:**
- [x] Run: `bun install`, `bun test apps/api`, `bun run typecheck`.
- [x] Start API and check `GET /health`.

**Dependencies:** Task 2  
**Files likely touched:** `package.json`, `tsconfig.base.json`, `apps/api/package.json`, `apps/api/src/app.ts`, `apps/api/src/app.test.ts`  
**Estimated scope:** M

---

## Task 4: Move the Next.js scaffold into `apps/web` and keep builds working

**Description:** Relocate the existing Next.js app, components, hooks, lib, public assets, and configurations under `apps/web` as a workspace package, preserving Tailwind/shadcn setup and making root build/dev scripts orchestrate both apps.

**Acceptance criteria:**
- [x] Existing Next.js page renders from `apps/web` and `bun run build` builds web (and API) from the workspace root.
- [x] Tailwind/shadcn styles and imports still work after the move.
- [x] No duplicate root Next app remains to confuse routing/builds.

**Verification:**
- [x] Run: `bun run build`, `bun run typecheck`, `bun run lint`.
- [x] Start dev and load the existing page from `apps/web`.

**Dependencies:** Task 3  
**Files likely touched:** `apps/web/package.json`, `apps/web/tsconfig.json`, `apps/web/next.config.ts`, `apps/web/app/layout.tsx`, `apps/web/app/page.tsx` (plus moving existing folders/config)  
**Estimated scope:** M

---

## Task 5: Define shared Zod schemas for works, search requests/responses, and errors

**Description:** Create the `packages/schemas` package containing domain types and Zod contracts for works/editions/provenance, search params, filters, search/detail/similar/popular/category responses, and API errors.

**Acceptance criteria:**
- [x] Work, Edition, Provenance, SearchRequest, SearchResponse, and ErrorEnvelope schemas are exported with inferred TypeScript types.
- [x] Search schema handles optional `q` only with filters, mode default, page/limit bounds, ratings, years, and category arrays.
- [x] Tests cover valid parse, invalid bounds, invalid mode, and response shapes.

**Verification:**
- [x] Run: `bun test packages/schemas`.
- [x] Run: `bun run typecheck`.

**Dependencies:** Task 3  
**Files likely touched:** `packages/schemas/package.json`, `packages/schemas/src/work.ts`, `packages/schemas/src/search.ts`, `packages/schemas/src/errors.ts`, `packages/schemas/src/schemas.test.ts`  
**Estimated scope:** M

---

## Checkpoint B: After Tasks 3–5

- [x] `bun install`, `bun test`, `bun run typecheck`, `bun run lint`, and `bun run build` pass on the workspace.
- [x] `/health` responds and web builds from `apps/web`.
- [x] Shared package boundaries compile cleanly (`web` imports schemas only).

---

## Phase 2 — Data Acquisition

## Task 6: Implement cached, rate-limited Open Library and Google Books clients

**Description:** Build source clients using documented APIs only: Open Library Search + Works/Editions for discovery/detail, and Google Books Volumes for enrichment. Include shared cached HTTP fetch with retry/backoff, rate limiting, clear User-Agent, and raw cache under `.cache/raw/`.

**Acceptance criteria:**
- [x] Open Library client can search by subject/category, fetch work/edition detail, and fetch cover metadata.
- [x] Google Books client can look up a volume by ISBN and by title + author with field selection.
- [x] Raw responses are cached and reused; retry/backoff and rate limiting exist; tests use mocked responses and assert no HTML scraping.

**Verification:**
- [x] Run: `bun test packages/ingestion`.
- [x] Optional live smoke for one Open Library and one Google Books lookup; confirm files appear under `.cache/raw/` (gitignored).

**Dependencies:** Task 5  
**Files likely touched:** `packages/ingestion/package.json`, `packages/ingestion/src/http-cache.ts`, `packages/ingestion/src/open-library.ts`, `packages/ingestion/src/google-books.ts`, `packages/ingestion/src/sources.test.ts`  
**Estimated scope:** M

---

## Task 7: Implement normalization, taxonomy mapping, and eligibility rules

**Description:** Normalize source payloads into the domain Work shape, map source categories/subjects onto the 15-category controlled taxonomy (primary + max 3), derive keywords, clean descriptions, normalize ISBNs, and apply eligibility rules.

**Acceptance criteria:**
- [x] Only listed eligibility failures are rejected: missing title/author/description/category-or-subject; optional fields remain optional.
- [x] Taxonomy mapping produces deterministic slugs, max 3 categories with primary first, and preserves richer subjects/keywords.
- [x] Unit tests cover dirty descriptions, missing fields, category aliases, ISBN normalization, and eligibility boundaries.

**Verification:**
- [x] Run: `bun test packages/ingestion`.
- [x] Run: `bun run typecheck`.

**Dependencies:** Task 6  
**Files likely touched:** `packages/ingestion/src/taxonomy.ts`, `packages/ingestion/src/normalize.ts`, `packages/ingestion/src/eligibility.ts`, `packages/ingestion/src/normalize.test.ts`  
**Estimated scope:** M

---

## Task 8: Implement dedupe, edition grouping, and deterministic work IDs

**Description:** Deduplicate records by ISBN-13 → ISBN-10 → Open Library work ID → normalized title + author, group editions under one work, avoid merging conflicting records, and generate deterministic work IDs.

**Acceptance criteria:**
- [x] Same work via different ISBNs/IDs groups with editions nested; unrelated same-title different-author records stay separate.
- [x] Work IDs are deterministic from OL work ID or documented hash fallback and stable across runs.
- [x] Tests cover all four dedupe levels and conflict rejection.

**Verification:**
- [x] Run: `bun test packages/ingestion`.
- [x] Run a fixture dedupe pass and confirm counts/grouping in output.

**Dependencies:** Task 7  
**Files likely touched:** `packages/ingestion/src/dedupe.ts`, `packages/ingestion/src/ids.ts`, `packages/ingestion/src/dedupe.test.ts`  
**Estimated scope:** S/M

---

## Checkpoint C: After Tasks 6–8

- [x] Source, normalization, taxonomy, eligibility, and dedupe tests pass.
- [x] Fixture run demonstrates one work with multiple editions and no unrelated merges.

---

## Task 9: Implement ingestion orchestrator, snapshot writer, manifest, and CLI

**Description:** Compose discovery, detail fetch, normalization, dedupe, enrichment, eligibility, quota selection, and snapshot writing. Produce `books.json` and `manifest.json` atomically and expose `bun run ingest` with cache/fixture/live modes.

**Acceptance criteria:**
- [x] Orchestrator selects works to meet quotas, enriches with Google Books by precedence rules, rejects ineligible records with reasons, and groups editions.
- [x] Manifest records counts, category coverage, rejection reasons, source provenance, and checksums; output is deterministic for identical inputs.
- [x] CLI writes atomically (no partial snapshot on failure) and supports fixture tests plus rerun without changes.

**Verification:**
- [x] Run: `bun test packages/ingestion`.
- [x] Run fixture ingestion twice and diff outputs; run CLI `--dry-run`.

**Dependencies:** Tasks 6–8  
**Files likely touched:** `packages/ingestion/src/orchestrator.ts`, `packages/ingestion/src/manifest.ts`, `packages/ingestion/src/cli.ts`, `packages/ingestion/src/orchestrator.test.ts`  
**Estimated scope:** M

---

## Task 10: Acquire and curate the ~2,000-work snapshot meeting quotas

**Description:** Run live ingestion against Open Library and Google Books, adjust only the recorded query plan/taxonomy mapping to meet category floors/caps, and commit the cleaned snapshot plus manifest after confirming source/license fields.

**Acceptance criteria:**
- [x] `data/catalog/books.json` contains ~2,000 eligible unique works with ≥100 per primary category and no primary category above ~12%, or shortfalls are documented in the manifest.
- [x] Every work has required fields, provenance, and optional-field fallbacks handled; ratings/popular eligibility coverage is reported.
- [x] `data/catalog/manifest.json` is committed and source-terms/licensing check is recorded.

**Verification:**
- [x] Run: `bun run ingest` again and confirm no unintended diff.
- [x] Run the snapshot validation test/report: counts, quotas, required fields, duplicate checks.
- [x] Owner reviews the data summary at Checkpoint D.

**Dependencies:** Task 9  
**Files likely touched:** `data/catalog/books.json`, `data/catalog/manifest.json`  
**Estimated scope:** M (curation-heavy)

---

## Checkpoint D: After Tasks 9–10

- [x] Snapshot meets eligibility, quota, provenance, and uniqueness checks.
- [x] Manifest explains any category shortfall or rejection spike.
- [x] Owner reviews the catalog summary before embedding spend/effort.

---

## Phase 3 — Embeddings and LanceDB

## Task 11: Implement embedding provider interface, versioned templates, and OpenCode Go adapter

**Description:** Create `packages/embeddings` with the provider interface, document/query templates under explicit versions, description cap, and an OpenCode Go adapter using the verified endpoint/model/dimensions and typed errors.

**Acceptance criteria:**
- [x] Document template includes only approved fields, omits missing fields, and caps description at 6,000 normalized characters.
- [x] Query template follows the verified model-native instruction format; both templates expose version identifiers.
- [x] Adapter requests 4096 dimensions/model from OpenCode Go, returns vectors + model metadata, maps errors, and tests run with a fake fetch; key never logged.

**Verification:**
- [x] Run: `bun test packages/embeddings`.
- [x] Run: `bun run typecheck`.

**Dependencies:** Tasks 1, 5  
**Files likely touched:** `packages/embeddings/package.json`, `packages/embeddings/src/provider.ts`, `packages/embeddings/src/templates.ts`, `packages/embeddings/src/opencode-go.ts`, `packages/embeddings/src/embeddings.test.ts`  
**Estimated scope:** M

---

## Task 12: Implement LanceDB schema, repository, and FTS/vector index setup

**Description:** Create the `books` LanceDB table schema and repository operations: open local DB, create table with fixed vector + embedding metadata, create FTS index over the approved columns, and expose vector search, BM25 search, exact/structured lookup, and filter-ready queries.

**Acceptance criteria:**
- [x] Table stores work metadata, edition/provenance JSON, embedding metadata fields, and 4096-dim float vector.
- [x] Repository supports creation, upsert, vector search, FTS query, and exact/filtered queries under the runtime proven in Task 2.
- [x] Integration tests on a temp directory verify persistence, FTS + vector calls, and cosine similarity semantics (identical ≈ 1, orthogonal ≈ 0).

**Verification:**
- [x] Run: `bun test packages/engine`.
- [x] Run: `bun run typecheck`.

**Dependencies:** Tasks 2, 5  
**Files likely touched:** `packages/engine/package.json`, `packages/engine/src/schema.ts`, `packages/engine/src/lancedb.ts`, `packages/engine/src/repository.ts`, `packages/engine/src/repository.test.ts`  
**Estimated scope:** M

---

## Task 13: Implement idempotent batch embedding and index-build CLI

**Description:** Build the batch embedding step and `bun run embed` command: read the committed snapshot, render versioned input text, skip unchanged works via input hash/model/template, embed in batches, normalize vectors, and write rows + FTS index to LanceDB.

**Acceptance criteria:**
- [x] Re-running with unchanged snapshot/model/templates makes no provider calls; changed metadata or template re-embeds affected works.
- [x] Stored rows include model ID, dimension, input/query version, input hash, and embedded timestamp; vectors are L2-normalized.
- [x] Missing API key or provider failure aborts clearly without leaving a half-built index; tests use fake provider.

**Verification:**
- [x] Run: `bun test packages/engine` and `bun test packages/embeddings`.
- [x] Run the build command against fixture snapshot and fake provider twice; assert second run is a no-op.

**Dependencies:** Tasks 11, 12  
**Files likely touched:** `packages/embeddings/src/batch.ts`, `packages/engine/src/build-index.ts`, `packages/engine/src/build-index.test.ts`, `scripts/embed.ts`  
**Estimated scope:** M

---

## Checkpoint E: After Tasks 11–13

- [x] Embedding template, adapter, schema, and index-build tests pass.
- [x] Idempotent rebuild is proven with a fake provider.
- [x] No secret values appear in logs, files, or test fixtures.

---

## Task 14: Build the real embedding index and verify vectors/similarity semantics

**Description:** Run the real embedding build against the committed snapshot with the owner's OpenCode Go key, verify row counts and metadata, and record an index manifest.

**Acceptance criteria:**
- [x] Every eligible work in the snapshot is embedded with `qwen3-embedding-8b`, 4096 dims, and version metadata.
- [x] Second run makes zero provider calls; real-data checks confirm similarity range/ordering and identical-vector semantics.
- [x] `data/catalog/embedding-manifest.json` records counts, model, dimensions, template versions, and checksums; `.data/lancedb` remains gitignored.

**Verification:**
- [x] Run: `bun run embed` twice.
- [x] Run a real similarity sanity script/test against the built DB and review counts.

**Dependencies:** Task 13  
**Files likely touched:** `data/catalog/embedding-manifest.json`, `.gitignore`  
**Estimated scope:** S

---

## Checkpoint F: After Task 14

- [x] Built LanceDB index matches snapshot row count and embedding metadata.
- [x] Real vector search and FTS both work against the built index.

---

## Phase 4 — Retrieval Engine and API

## Task 15: Implement title/ISBN normalization and filter-aware exact-match tier

**Description:** Implement query normalization for title equality and valid ISBN-10/13 matching, and the exact tier that respects filters and reports `matched`, `not_in_catalog`, or `excluded_by_filters`.

**Acceptance criteria:**
- [x] Title matching handles case, punctuation, whitespace; ISBN matching handles separators and ISBN-10 ↔ ISBN-13 equivalence.
- [x] Active filters can exclude an exact work, producing `excluded_by_filters`; absent titles/ISBNs produce `not_in_catalog`.
- [x] Author/publisher are not in the exact tier; tests cover all statuses and invalid ISBN input.

**Verification:**
- [x] Run: `bun test packages/engine`.
- [x] Run: `bun run typecheck`.

**Dependencies:** Task 12  
**Files likely touched:** `packages/engine/src/query-normalize.ts`, `packages/engine/src/exact.ts`, `packages/engine/src/exact.test.ts`  
**Estimated scope:** M

---

## Task 16: Implement vector + BM25 retrieval, RRF fusion, lexical boosts, and tie-breaking

**Description:** Build the two candidate retrievers (depth 50 each), lexical exact-author/publisher boost, RRF fusion at k=60, and rating-only tie-breaking while preserving semantic similarity and match types.

**Acceptance criteria:**
- [x] RRF implementation matches hand-computed cases including documents in both/one list; k=60; ranks are 1-based.
- [x] Exact author/publisher matches reorder the lexical list before fusion; rating/ratings count only break exact fused-score ties.
- [x] Results carry `similarity` only for semantic hits (`null` for lexical-only) and `matchTypes` accurately.

**Verification:**
- [x] Run: `bun test packages/engine`.
- [x] Run fusion tests over deterministic fixtures.

**Dependencies:** Task 12  
**Files likely touched:** `packages/engine/src/rrf.ts`, `packages/engine/src/hybrid.ts`, `packages/engine/src/rrf.test.ts`, `packages/engine/src/hybrid.test.ts`  
**Estimated scope:** M

---

## Task 17: Implement search orchestration for all modes, pagination, and missing-book states

**Description:** Compose exact tier, hybrid/lexical/semantic paths, browse mode, filters, dedupe between exact and hybrid, pagination window, and response fields into a single engine `searchBooks` entry point.

**Acceptance criteria:**
- [x] `auto` returns exact hits first + hybrid alternatives excluding exact IDs; `lexical` uses exact + BM25 only; `semantic` uses vectors only; filter-only requests use browse mode.
- [x] Missing exact title returns `not_in_catalog` and labeled alternatives; `excluded_by_filters` is distinct; author/publisher queries work lexically.
- [x] Page/limit bounds and 50-result retrieval window produce correct `total`/`hasMore`; filter validation failures are explicit.

**Verification:**
- [x] Run: `bun test packages/engine`.
- [x] Run mode-by-mode fixture tests for exact, missing, filtered, paginated, and browse cases.

**Dependencies:** Tasks 15, 16  
**Files likely touched:** `packages/engine/src/search.ts`, `packages/engine/src/filters.ts`, `packages/engine/src/pagination.ts`, `packages/engine/src/search.test.ts`  
**Estimated scope:** M

---

## Checkpoint G: After Tasks 15–17

- [x] Engine tests pass for exact, lexical, semantic, auto, browse, filtering, pagination, and missing-book scenarios.
- [x] Exact results never carry a fabricated similarity; semantic scores are preserved correctly.

---

## Task 18: Implement similar-book and Bayesian-popularity services

**Description:** Implement the similar-book service using a work's stored vector with self-exclusion and filters, and the popularity service with Bayesian weighting, minimum ratings, and labeled fallback.

**Acceptance criteria:**
- [x] Similar returns semantic neighbors with non-null similarity, excludes the source work, respects filters, and handles unknown source ID.
- [x] Popular applies the approved formula, minimum ratings count, configurable priors, and returns `basis` (`bayesian_rating` or `most_rated_fallback`).
- [x] Tests cover identical-vector exclusion, filtered similar results, sparse-rating fallback, and popularity ordering/tie-break.

**Verification:**
- [x] Run: `bun test packages/engine`.
- [x] Run: `bun run typecheck`.

**Dependencies:** Task 12, Task 17  
**Files likely touched:** `packages/engine/src/similar.ts`, `packages/engine/src/popular.ts`, `packages/engine/src/similar.test.ts`, `packages/engine/src/popular.test.ts`  
**Estimated scope:** M

---

## Task 19: Wire unified search and book-detail API routes with validation

**Description:** Create API dependency context (repository/engine/provider injection), implement `GET /api/books/search` and `GET /api/books/:id`, validate inputs with shared Zod schemas, and map errors/upstream failures.

**Acceptance criteria:**
- [x] Search route parses params, calls engine, returns contract response with retrieval mode/exact status/pagination, and returns `400` structured errors on invalid input.
- [x] Detail route returns full work with editions/provenance or `404`.
- [x] Embedding provider failure maps to `502` retryable error; responses/tests never expose API keys.

**Verification:**
- [x] Run API contract tests for search modes, validation failures, detail found/not-found, and upstream failure.
- [x] Run: `bun run typecheck`.

**Dependencies:** Tasks 17, 18  
**Files likely touched:** `apps/api/src/context.ts`, `apps/api/src/routes/books.ts`, `apps/api/src/app.ts`, `apps/api/src/routes/books.test.ts`  
**Estimated scope:** M

---

## Task 20: Wire similar, popular, and categories routes with upstream error mapping

**Description:** Add remaining API endpoints: similar books (filters + pagination), popular books (limit/category + basis), and categories (slug, label, count). Ensure consistent error envelope and query validation.

**Acceptance criteria:**
- [x] `/api/books/:id/similar` returns scored neighbors excluding source, honors filters/pagination, and `404`s on unknown ID.
- [x] `/api/books/popular` returns ordered items with `basis` and supports category/limit; `/api/categories` returns counts.
- [x] Invalid params return `400`; upstream/unknown errors use the shared error envelope.

**Verification:**
- [x] Run API contract tests for all remaining endpoints.
- [x] Start API and curl each endpoint against the built LanceDB catalog.

**Dependencies:** Task 19  
**Files likely touched:** `apps/api/src/routes/books.ts`, `apps/api/src/routes/categories.ts`, `apps/api/src/app.ts`, `apps/api/src/routes/remaining.test.ts`  
**Estimated scope:** M

---

## Checkpoint H: After Tasks 18–20

- [x] Full API contract test suite passes.
- [x] Curl smoke confirms search, detail, similar, popular, and categories.
- [x] API server `.env` key is never echoed in responses or logs.

---

## Phase 5 — Frontend

## Task 21: Study visual references and write the UI design contract

**Description:** Collect two to three relevant reference screens/product patterns, study hierarchy, density, navigation, controls, responsive behavior, and states, and write a design contract for the three pages without copying branding/layout verbatim.

**Acceptance criteria:**
- [x] 2–3 references reviewed; decisions about hierarchy, density, controls, responsive rules, and states recorded.
- [x] Contract names each screen's job, primary action, required states, and patterns to reject (purple gradients, generic SaaS hero, stock grid, etc.).
- [x] Owner reviews the design contract before visual implementation.

**Verification:**
- [x] Manual review of `docs/ui/design-contract.md` with the owner.

**Dependencies:** None (can run in parallel with backend work)  
**Files likely touched:** `docs/ui/design-contract.md`  
**Estimated scope:** S

---

## Task 22: Implement editorial design tokens, typography, and app shell

**Description:** Translate the design contract into the web app's design tokens, typography, warm neutral palette, focus styles, and shared header/footer shell with search entry and navigation.

**Acceptance criteria:**
- [x] Serif display + sans body typography, editorial spacing/radius tokens, and accessible contrast are implemented via Tailwind/CSS variables (no arbitrary one-off values).
- [x] Shell includes skip link, site navigation, search access, and responsive header/footer.
- [x] No AI-aesthetic patterns (purple default palette, decorative gradients, shadow-heavy chrome) appear.

**Verification:**
- [x] Run: `bun run build`.
- [x] Manual check: keyboard focus order, skip link, contrast, 320/1440 px shell layout.

**Dependencies:** Tasks 21, 4  
**Files likely touched:** `apps/web/app/globals.css`, `apps/web/app/layout.tsx`, `apps/web/components/site-header.tsx`, `apps/web/components/site-footer.tsx`  
**Estimated scope:** M

---

## Task 23: Build shared book card, cover fallback, similarity indicator, and page state components

**Description:** Implement reusable presentation components: BookCover with placeholder fallback, BookCard, SimilarityIndicator with explanatory copy, and loading skeleton/empty/error components.

**Acceptance criteria:**
- [x] BookCard renders cover/title/authors/description/category and only shows rating when present and similarity only when non-null.
- [x] SimilarityIndicator displays decimal value and clear non-probability/non-percentage label; cover fallback is accessible.
- [x] State components expose proper roles (`status`, `alert`, `aria-busy`), skeleton loading, and retry action; no inline arbitrary styling.

**Verification:**
- [x] Run: `bun run build` and `bun run typecheck`.
- [x] Manual spot check of states and labels for accessibility/semantics.

**Dependencies:** Tasks 22, 5  
**Files likely touched:** `apps/web/components/book-cover.tsx`, `apps/web/components/book-card.tsx`, `apps/web/components/similarity-indicator.tsx`, `apps/web/components/states.tsx`  
**Estimated scope:** S/M

---

## Checkpoint I: After Tasks 21–23

- [x] Design contract reviewed and reflected in tokens/shell/components.
- [x] Shell and components build; keyboard/focus, contrast, and responsive spot checks pass.

---

## Task 24: Build search-first home page with examples, categories, and popular books

**Description:** Build `/` as the editorial discovery surface: labeled search form that navigates to `/search?q=...`, clickable example queries, category navigation fed by the API, and the labeled popular books section. Add the server-side API client.

**Acceptance criteria:**
- [x] Submitting search (including with JS disabled via GET form) navigates to shareable `/search?q=...`.
- [x] Example queries, categories, and popular books load from real API/catalog; popular label reflects `basis` and is rating-based.
- [x] API failure shows an error state without breaking the page; layout is content-first (no generic hero).

**Verification:**
- [x] Run: `bun run build`.
- [x] Browser check at 320/768/1024/1440 px and keyboard-only search submission.

**Dependencies:** Tasks 20, 22, 23  
**Files likely touched:** `apps/web/app/page.tsx`, `apps/web/components/search-form.tsx`, `apps/web/lib/api.ts`, `apps/web/components/popular-books.tsx`, `apps/web/components/category-nav.tsx`  
**Estimated scope:** M

---

## Task 25: Build URL-driven search results page with exact/missing notices and states

**Description:** Build `/search` as a server-rendered URL-driven page using search params, displaying result cards, retrieval/exact status, missing-book notice with labeled alternatives, pagination display, plus loading/error routes.

**Acceptance criteria:**
- [ ] URL query/mode/filters/page drive the API request and rendered results; reload/back/forward preserve state.
- [ ] `not_in_catalog`, `excluded_by_filters`, and `matched` statuses display correct notices; `not_in_catalog` alternatives are labeled.
- [ ] Loading skeleton, API error with retry, and empty-results state are handled; similarity shown only when non-null.

**Verification:**
- [ ] Run: `bun run build`.
- [ ] Browser checks: exact hit, missing title, no results, invalid params, API failure.

**Dependencies:** Task 24  
**Files likely touched:** `apps/web/app/search/page.tsx`, `apps/web/app/search/loading.tsx`, `apps/web/app/search/error.tsx`, `apps/web/components/search-results.tsx`, `apps/web/components/exact-match-notice.tsx`  
**Estimated scope:** M

---

## Task 26: Build mode selector, filters, mobile drawer, and pagination

**Description:** Add the search mode selector (Auto / Keyword / Meaning), desktop filter sidebar (category, author, year, rating), accessible mobile filter drawer, clear-filters controls, and pagination controls that preserve query state.

**Acceptance criteria:**
- [ ] Changes update the URL (and reset page to 1 where appropriate); pagination preserves q/mode/filters; filters match API parameter names.
- [ ] Mobile drawer traps focus, closes on Escape/overlay, returns focus to trigger, and is keyboard operable.
- [ ] Controls have labels, visible focus, and do not rely on color alone.

**Verification:**
- [ ] Run: `bun run build` and `bun run typecheck`.
- [ ] Browser checks at 320/768/1024 px; keyboard-only filter change and drawer operation.

**Dependencies:** Task 25  
**Files likely touched:** `apps/web/components/search-filters.tsx`, `apps/web/components/mobile-filter-drawer.tsx`, `apps/web/components/search-mode-select.tsx`, `apps/web/components/pagination.tsx`  
**Estimated scope:** M

---

## Checkpoint J: After Tasks 24–26

- [ ] Search flow works end-to-end: home → `/search` → filters/mode → pagination → shareable URL.
- [ ] Loading, empty, error, exact, missing, and filtered-out states render correctly.

---

## Task 27: Build book detail page with metadata, provenance, editions, and similar books

**Description:** Implement `/books/[id]` with full metadata, cover, categories/subjects, ratings when present, source/external link/attribution, editions, similar books with similarity labels, plus loading and not-found states.

**Acceptance criteria:**
- [ ] All required metadata and optional fields render conditionally; provenance/external source and license/attribution are shown.
- [ ] Similar books show covers, titles, authors, scores, explanatory label, and link to details.
- [ ] Unknown ID renders 404 page; loading and error states are present; mobile layout remains usable.

**Verification:**
- [ ] Run: `bun run build`.
- [ ] Browser checks: existing work, work with missing rating/cover, similar navigation, unknown ID at 320/1440 px.

**Dependencies:** Tasks 23, 20  
**Files likely touched:** `apps/web/app/books/[id]/page.tsx`, `apps/web/app/books/[id]/loading.tsx`, `apps/web/app/books/[id]/not-found.tsx`, `apps/web/components/similar-books.tsx`, `apps/web/components/editions-list.tsx`  
**Estimated scope:** M

---

## Task 28: Complete UI accessibility, responsive, and state verification and fixes

**Description:** Run a structured audit of all three pages: keyboard navigation/focus, screen-reader structure, axe checks, responsive layouts, loading/empty/error/404 states, similarity copy, and contrast. Fix defects found.

**Acceptance criteria:**
- [ ] All interactive elements are keyboard accessible; focus order/visibility works; drawer/dialog follows APG pattern.
- [ ] Layouts verified at 320, 768, 1024, 1440 px; all required states and fallback content are handled.
- [ ] Accessibility checks show no serious/critical violations (or exceptions are documented with rationale); verification log records what was run and what could not run.

**Verification:**
- [ ] Run: `bun run lint`, `bun run typecheck`, `bun run build`.
- [ ] Manual browser + keyboard + axe checks on all pages; record in `docs/ui/verification.md`.

**Dependencies:** Tasks 24–27  
**Files likely touched:** `docs/ui/verification.md` and up to 4 affected components/pages per fix (split larger fixes into follow-up tasks)  
**Estimated scope:** M

---

## Checkpoint K: After Tasks 27–28

- [ ] All three pages work at all target widths with keyboard and accessibility checks passing.
- [ ] Real catalog data, missing-field fallbacks, loading, empty, error, and 404 states verified.
- [ ] Owner reviews the UI at Checkpoint K.

---

## Phase 6 — Evaluation

## Task 29: Curate and commit the evaluation set

**Description:** Author the committed evaluation dataset from catalog metadata: ~60 graded discovery queries, ~20 exact lookups, and ~10 similar-book seeds. Validate that every referenced ID exists and grades are complete.

**Acceptance criteria:**
- [ ] Counts meet spec (~60 discovery, ~20 exact, ~10 similar seeds), covering all 15 categories, cross-category topics, and missing-book scenarios.
- [ ] Each discovery query has 3–5 relevant works graded 2/1/0; exact cases cover title variants, ISBN-10/13, and authors.
- [ ] Validation test ensures IDs exist in snapshot and schema is valid; set is frozen before tuning with any later change requiring a recorded reason.

**Verification:**
- [ ] Run: `bun test eval`.
- [ ] Review coverage report and commit `eval/eval-set.json`.

**Dependencies:** Task 10 (can run parallel with engine/UI work)  
**Files likely touched:** `eval/eval-set.json`, `eval/validate.test.ts`  
**Estimated scope:** M

---

## Task 30: Implement evaluation metrics and runner

**Description:** Build metric functions (Precision@10, Recall@20, NDCG@10, MRR), baseline/mode execution against the engine, exact/author/similar checks, and a report writer. `bun run eval` runs independently of the frontend and exits non-zero when thresholds fail.

**Acceptance criteria:**
- [ ] Metric functions match hand-calculated examples in tests (including graded relevance for NDCG).
- [ ] Runner evaluates lexical-only, semantic-only, hybrid, exact lookups, author lookups, and similar-book duplicate checks; writes JSON + Markdown reports.
- [ ] Runner exits non-zero if any §10.3 threshold fails and uses no frontend code.

**Verification:**
- [ ] Run: `bun test eval` for metric functions and report formatting.
- [ ] Run: `bun run eval` against built index (may fail thresholds before Task 31; confirm report + exit behavior).

**Dependencies:** Tasks 17, 18, 29  
**Files likely touched:** `eval/metrics.ts`, `eval/metrics.test.ts`, `eval/run.ts`, `eval/report.ts`, `eval/run.test.ts`  
**Estimated scope:** M

---

## Task 31: Run baseline comparison, tune within spec, complete false-positive review

**Description:** Run the evaluation, compare lexical/semantic/hybrid baselines, tune only within approved levers (templates, depth, lexical fields, boosts, filters), manually inspect false positives, and commit the final report.

**Acceptance criteria:**
- [ ] Hybrid NDCG@10 ≥ lexical + 0.10; semantic contributes per spec; exact title/ISBN top-1 = 100%; author checks pass; zero similar-book duplicate editions.
- [ ] Manual false-positive review and known failures are documented in the report; evaluation set was not weakened/cherry-picked.
- [ ] `bun run eval` exits 0; final `eval/reports/latest.json` and `.md` are committed.

**Verification:**
- [ ] Run: `bun run eval`.
- [ ] Owner reviews the final evaluation report at Checkpoint L.

**Dependencies:** Task 30  
**Files likely touched:** `eval/reports/latest.json`, `eval/reports/latest.md` (plus up to 3 tuning files as needed)  
**Estimated scope:** M

---

## Checkpoint L: After Tasks 29–31

- [ ] Evaluation passes all thresholds or has an owner-approved documented blocker.
- [ ] Reports, manual false-positive notes, and commands are committed.
- [ ] Owner reviews evaluation results before delivery.

---

## Phase 7 — Delivery

## Task 32: Package API and web with Docker and Compose

**Description:** Add production Dockerfiles for `apps/api` and `apps/web`, a Compose file wiring services and secrets, and an API entrypoint that builds/reuses LanceDB from the committed snapshot in a persisted volume.

**Acceptance criteria:**
- [ ] `docker compose up --build` starts API + web, API builds/reuses LanceDB on a volume from the committed snapshot, and web reaches API.
- [ ] Missing `OPENCODE_API_KEY` fails with a clear log; the key is passed server-side only and never baked into public assets.
- [ ] Health checks and .dockerignore exist; fresh-volume startup verified.

**Verification:**
- [ ] Run: `docker compose up --build` from clean volumes; smoke search, detail, similar, popular, categories.
- [ ] Confirm web bundle/network requests expose no embedding key.

**Dependencies:** Tasks 28, 31  
**Files likely touched:** `apps/api/Dockerfile`, `apps/web/Dockerfile`, `docker-compose.yml`, `scripts/docker-entrypoint.sh`, `.dockerignore`  
**Estimated scope:** M

---

## Task 33: Write README, data-source/licensing, and deployment documentation

**Description:** Document the project for developers and reviewers: overview/architecture, commands, environment variables, ingestion/embedding/evaluation reproducibility, data sources/licensing/attribution, evaluation results summary, Docker local flow, and deployment steps.

**Acceptance criteria:**
- [ ] Fresh-clone path is documented: install → embed/setup → dev → eval → Docker, with required env vars and no secrets.
- [ ] Data source, license/attribution notes, evaluation summary, and architecture boundaries are accurate.
- [ ] Deployment guide explains owner-supplied hosting account/secret and the container/volume requirements.

**Verification:**
- [ ] Follow commands from a clean checkout (or simulated clean copy); verify links and examples.
- [ ] Owner review of README and docs.

**Dependencies:** Tasks 31, 32  
**Files likely touched:** `README.md`, `docs/data-sources.md`, `docs/deployment.md`, `.env.example`  
**Estimated scope:** M

---

## Task 34: Run final verification, prepare deployment, and deploy with owner credentials

**Description:** Execute the complete verification checklist against spec §19, resolve small final defects, prepare production config, and deploy using owner-provided hosting credentials and `OPENCODE_API_KEY`. If credentials are unavailable, deliver a verified deployment handoff and record the gap.

**Acceptance criteria:**
- [ ] `bun test`, `bun run typecheck`, `bun run lint`, `bun run build`, `bun run eval`, and clean Docker Compose smoke all pass.
- [ ] Spec success criteria 1–13 are verified in `docs/verification.md`; UI manual checks are recorded.
- [ ] With credentials: public URL is live and smoke-tested. Without credentials: deployment-ready handoff is complete and the external gap is explicitly recorded.

**Verification:**
- [ ] Run all listed commands; perform live smoke on search, exact hit, missing-title alternatives, similar, popular, and detail.
- [ ] If deployed, verify public URL in a clean browser session.

**Dependencies:** Task 33  
**Files likely touched:** `docs/verification.md`, `docs/deployment.md` (plus at most 3 issue-specific final fixes; larger issues get follow-up tasks)  
**Estimated scope:** M

---

## Checkpoint M: After Tasks 32–34

- [ ] All 13 success criteria in spec §19 are verified and recorded.
- [ ] Local Docker flow works from a clean state; public URL is live or the credential-dependent gap is documented.
- [ ] Owner accepts the finished MVP.
