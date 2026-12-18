# Spec: Book Discovery & Recommendation Engine — V2.0 (MVP)

**Status:** Draft for approval  
**Date:** 2026-12-16  
**Intent record:** [Confirmed Intent](../intent/book-discovery-mvp.md)  
**Supersedes:** Draft v1.0

## 1. Objective

Build an open-source, English-language book discovery platform that demonstrates strong recommendation engineering inside a real, usable product. Readers can describe what they want in natural language, look up exact titles or ISBNs, browse by category, and find books similar to one they already have.

The project is a portfolio and engineering showcase for employers and developers, not a commercial product. There are no accounts and no subscription.

**What must land:** retrieval quality, demonstrated by a reproducible evaluation. **What supports it:** a clean modular architecture, a polished editorial interface, honest data provenance, and documentation that lets another developer run the project.

### Success summary

1. A live, usable app and a reproducible repository.
2. Hybrid search clearly beats keyword-only search on a committed evaluation set.
3. Exact title and ISBN lookups remain reliable.
4. Similar-book recommendations contain no duplicate editions.
5. Another developer can install, ingest, embed, evaluate, and run the app from the documentation.

## 2. Confirmed Scope and Decisions

| Area | Decision |
|---|---|
| Catalog | ~2,000 validated works, balanced across 15 categories; one searchable record per work |
| Sources | Open Library canonical; Google Books enrichment; documented APIs only, no HTML scraping |
| Who acquires data | The implementation agent builds and runs ingestion; the owner supplies no data |
| Eligibility | Title + ≥1 author + non-empty description + ≥1 category/subject required; other fields optional |
| Embedding model | `qwen3-embedding-8b` via OpenCode Go behind a provider interface |
| Embedding input | Title, subtitle, authors, categories, subjects, keywords, capped description; no structured fields |
| Vectors | 4096 dimensions, L2-normalized, LanceDB, cosine metric |
| Search | Exact title/ISBN tier in auto mode; otherwise LanceDB vector + BM25 fused with RRF, k = 60 |
| Filters | Structured metadata filters applied before retrieval |
| Popular | Bayesian-weighted rating with a minimum rating count; never labeled "trending" |
| Stack | Bun workspace monorepo; Next.js web; Hono API; LanceDB; Zod; `bun test` |
| Search API | One unified `GET /api/books/search` plus detail, similar, popular, and categories endpoints |
| UI | Editorial/library direction; home, shareable search results, and book detail pages |
| Evaluation | ~60 discovery queries, ~20 exact lookups, ~10 similar seeds; hybrid must beat lexical by ≥0.10 NDCG@10 |
| Data in git | Cleaned catalog snapshot and evaluation set committed; raw responses, vectors, and LanceDB generated |
| Delivery | Docker Compose locally; live public URL as the end goal using owner-provided hosting and secret |

## 3. Domain Model

The metadata model is independent of the vector representation. The domain `Work` never contains a vector; the LanceDB row composes the work with embedding metadata and the vector column.

```ts
export type SourceName = "open_library" | "google_books";

export interface Edition {
  editionId: string;
  title?: string;
  isbn10: string[];
  isbn13: string[];
  publisher?: string;
  publishedDate?: string;
  coverUrl?: string;
  source: SourceName;
  sourceUrl?: string;
}

export interface Provenance {
  source: SourceName;
  sourceId: string;
  sourceUrl?: string;
  fields: string[]; // fields whose values came from this source
  license?: string;
  attribution?: string;
}

export interface Work {
  id: string; // deterministic: "ol-" + Open Library work id, or a hash fallback
  title: string;
  subtitle?: string;
  authors: string[];
  description: string;
  categories: string[]; // controlled taxonomy, max 3; first is primary
  subjects: string[];
  keywords: string[];
  publisher?: string;
  publishedDate?: string;
  publishedYear?: number;
  isbn10: string[];
  isbn13: string[];
  language: string;
  coverUrl?: string;
  rating?: number;
  ratingsCount?: number;
  editions: Edition[];
  identifiers: {
    openLibraryWorkId?: string;
    googleBooksId?: string;
    internetArchiveId?: string;
  };
  provenance: Provenance[];
  source: string; // primary source, "open_library"
  sourceUrl?: string;
  license?: string;
  attribution?: string;
  createdAt: string;
  updatedAt: string;
}
```

### Data rules

- `description` means non-empty after trimming; HTML is stripped and whitespace normalized.
- `categories` are mapped from source subjects/categories into the controlled taxonomy. `subjects` remain the richer uncontrolled terms.
- `keywords` are normalized, deduplicated terms derived from subjects and source keywords.
- Ratings are on a 0–5 scale. A rating without a `ratingsCount` is not used for popularity.
- The stable `id` is derived from the Open Library work ID. For records without one, use a deterministic hash of normalized title + first author.
- ISBNs are stored in both forms per edition, and normalized for comparison (separators removed, ISBN-10 converted to ISBN-13 for matching).

## 4. Data Acquisition Pipeline

### 4.1 Sources and precedence

**Open Library (canonical):** work identity, title, authors, subjects, ISBNs, editions, publication metadata, and covers when available. Use the documented Search API for discovery and Works/Editions endpoints for detail. No HTML scraping.

**Google Books (enrichment):** match by normalized ISBN first, then normalized title + author. Fill missing descriptions, categories, publisher, cover, and publication data. Supply rating and ratings count where available; ratings prefer Google Books when present, otherwise Open Library.

Precedence rules:

- Open Library identity and title/author fields are never overwritten.
- Existing Open Library descriptions/categories/publisher/cover are kept; Google Books fills gaps only.
- Every field's contributing source is recorded in `provenance`.
- A Google Books match with weak title/author agreement is rejected rather than merged.

### 4.2 Controlled category taxonomy

Seed categories: Technology, Science, Mathematics, Fiction, Fantasy, Mystery, History, Philosophy, Psychology, Business, Economics, Biography, Self-improvement, Literature, Poetry. The taxonomy is extensible. Each work gets at most three categories; the first is primary and is used for quotas.

### 4.3 Sampling and quotas

- Target: ~2,000 validated works after enrichment and dedupe.
- Per-category floor: ~100 works by primary category.
- Per-category cap: no primary category above ~12% of the catalog.
- Within a category, select a mix of titles with rating signal and mid-list titles, using a deterministic, recorded query plan and seed so the snapshot is reproducible.
- If a category cannot meet its floor after eligibility checks, record the shortfall in the manifest rather than padding it with irrelevant titles.

### 4.4 Eligibility

A record is eligible for embedding and display only when it has, after enrichment:

- a non-empty title;
- at least one valid author;
- a non-empty description;
- at least one category or subject.

Cover, rating, ratings count, ISBN, publisher, and publication date are optional. Ineligible records are excluded from the snapshot and counted by reason in the manifest.

### 4.5 Deduplication and edition grouping

Deduplication priority:

1. ISBN-13
2. ISBN-10
3. Open Library work ID
4. Normalized title + first author

Records matching on these keys are grouped under one work. Different ISBNs/editions of the same work are nested as `editions`. Records that merely share a title are not merged when author or identifiers conflict. Dedupe decisions and counts are recorded in the manifest.

### 4.6 Pipeline stages

`discover → fetch detail → normalize → validate → dedupe/group → enrich → validate eligibility → write snapshot → build embeddings → build LanceDB`

- All network stages use caching, retries with backoff, rate limiting, and a clear User-Agent.
- Raw responses are cached under `.cache/raw/` and are gitignored.
- Ingestion is idempotent: rerunning against the same snapshot produces identical work records; changed source inputs produce a reviewable diff.
- Provenance, license, and attribution are retained per source and checked before the normalized snapshot is committed.

### 4.7 Committed artifacts

```text
data/catalog/books.json       # normalized, validated Work[] snapshot (no vectors)
data/catalog/manifest.json    # counts, quota coverage, rejections, checksums, sources
eval/eval-set.json            # committed evaluation queries and graded relevant ids
.cache/raw/                   # raw API cache (gitignored)
.data/lancedb/                # generated LanceDB storage (gitignored)
```

## 5. Embedding Pipeline

### 5.1 Provider

Primary provider: OpenCode Go's OpenAI-compatible embeddings endpoint:

- Endpoint: `https://opencode.ai/inference/go/openai/v1/embeddings`
- Model: `qwen3-embedding-8b`
- Requested dimensions: `4096`
- Auth: `OPENCODE_API_KEY`, server-side only

The provider is abstracted:

```ts
export interface EmbeddingProvider {
  readonly modelId: string;
  readonly dimensions: number;
  embedDocuments(texts: string[], templateVersion: string): Promise<EmbeddingResult[]>;
  embedQuery(text: string, templateVersion: string): Promise<EmbeddingResult>;
}
```

The implementation verifies model access, response shape, and metering under the owner's Go subscription before building on it. All costs and limits are documented in the README.

### 5.2 Document input

One combined labeled text block per work. Missing fields are omitted; the description is capped at 6,000 normalized characters (~1,500 tokens).

```text
Title: Effective TypeScript
Subtitle: ...
Authors: Dan Vanderkam
Categories: Technology, Software Engineering
Subjects: TypeScript, JavaScript, Type Systems
Keywords: ...
Description: <capped description>
```

Never embedded: ratings, ratings count, ISBNs, image URLs, publication dates, popularity, identifiers.

The exact template lives in code under a version identifier (e.g., `doc-v1`). Changing the template, cap, or field set requires a new version and re-embedding.

### 5.3 Query input

Queries use the Qwen-recommended instruction format for queries, while documents remain plain labeled text. The exact query instruction is pinned in code under its own version (e.g., `query-v1`) and verified against Qwen's model documentation during implementation. Query text is normalized (trimmed, whitespace collapsed) before embedding.

### 5.4 Generation, storage, and versioning

- Embeddings are batch-generated from the committed snapshot during setup/ingestion, never during a search request except for the incoming query.
- Every row stores: `embedding`, `embeddingModel`, `embeddingDimension`, `embeddingInputVersion`, `embeddingQueryVersion`, `embeddingInputHash`, `embeddedAt`.
- `embeddingInputHash` covers model ID, document template version, and rendered input. Unchanged books are not re-embedded.
- Vectors are L2-normalized before storage as float32.
- LanceDB `books` row = work fields + normalized title + embedding metadata + `embedding` fixed-size vector + timestamps.
- FTS index covers title, authors, publisher, description, subjects, and categories. ISBN lookup uses structured equality; exact title uses normalized-title equality.

## 6. Retrieval and Ranking Engine

The engine is independent of Next.js and callable from scripts/tests.

### 6.1 Filters

Applied before retrieval in both vector and lexical paths:

- `category` (one or more; OR within category, AND with other filter types)
- `author`
- `yearFrom`, `yearTo`
- `minRating`, `maxRating`

Filters operate only on structured metadata, never on embedded text.

### 6.2 Modes

- **`auto`** (default): exact title/ISBN tier first, then hybrid retrieval.
- **`lexical`**: exact tier + BM25 only; no embeddings. This is the keyword-only evaluation baseline.
- **`semantic`**: vector search only; no exact tier or lexical path.
- **Browse**: when `q` is absent but at least one filter is present, list filtered works by popularity score, then ratings count, with unrated works last.

### 6.3 Exact tier

- Runs on the normalized query for title equality and on valid normalized ISBN-10/ISBN-13 equality (including ISBN-10 ↔ ISBN-13 equivalence).
- Respects active filters. If an exact work exists in the catalog but is excluded by filters, `exactMatch.status = "excluded_by_filters"`; if no matching work exists, `"not_in_catalog"`; otherwise `"matched"`.
- Exact hits appear first, tagged `matchTypes: ["exact"]`, with `similarity: null`.
- In `auto` mode, hybrid results follow exact hits and exclude works already shown as exact.
- If no exact title/ISBN matches, the API returns `exactMatch.status = "not_in_catalog"` and the UI clearly labels the hybrid results as alternatives, not the missing book.
- Author and publisher are not exact-tier: they use lexical search, where normalized exact author/publisher matches are boosted to the top of the lexical list before fusion.

### 6.4 Hybrid fusion

1. Run vector search and BM25 search, each over the filtered set, each with retrieval depth 50.
2. Lexical list applies exact author/publisher boost before ranking positions are assigned.
3. Fuse by Reciprocal Rank Fusion:

\[
\operatorname{RRF}(d) = \sum_{r \in \{\text{semantic},\text{lexical}\}} \frac{1}{k + \operatorname{rank}_r(d)}, \quad k = 60
\]

Ranks are 1-based. A document found by only one retriever uses only that term. Rating/ratings count break exact RRF ties only; popularity never overrides relevance.

### 6.5 Similar books

- Use the selected work's stored vector.
- Exclude the selected work ID. Because all editions are one work record, duplicate editions cannot be returned.
- Apply the same pre-filters when supplied.
- Retrieve top 50 nearest works, return cosine similarity for each.
- No exact tier and no lexical path.

### 6.6 Similarity semantics

- LanceDB uses the cosine metric; vectors are already normalized.
- Convert distance to cosine similarity with the API's verified formula (`1 - distance` for LanceDB cosine distance, confirmed during the compatibility spike) and clamp only for display if needed.
- Unit test guarantees: identical vector ≈ 1, orthogonal ≈ 0, opposite ≈ -1, and result ordering is stable.
- API returns raw `similarity` in [-1, 1]. UI shows a decimal (e.g., `0.84`) labeled as model similarity, never a percentage or probability.
- `similarity` is `null` for exact or lexical-only results. The UI never fabricates a semantic score.

### 6.7 Pagination

- Retrieval depth is 50 per retriever; fused results are capped at 50.
- `page` default 1; `limit` default 20, max 50.
- `pagination.total` is the number of ranked results available in the retrieval window (not an exhaustive catalog match count). `hasMore` indicates more ranked candidates exist.

### 6.8 Popular books

For works with `ratingsCount >= minRatings` (initial value 10) and a rating:

\[
\text{score} = \frac{v}{v + m} R + \frac{m}{v + m} C
\]

- `R` = work average rating, `v` = ratings count, `C` = catalog mean rating, `m` = 50 (initial prior weight; configurable and documented).
- Sort by score descending, then ratings count descending.
- Label: "Popular by reader ratings." Never use "trending" or time-based language.
- If fewer than 12 works qualify (or fewer within a category filter), fall back to most-rated with `basis: "most_rated_fallback"` and label the UI accordingly.

## 7. System Architecture

### 7.1 Monorepo

Bun workspace monorepo:

```text
apps/web               Next.js App Router frontend; imports shared schemas only
apps/api               Hono HTTP API; validates input, calls engine/provider
packages/schemas       Zod request/response contracts and shared domain types
packages/embeddings    EmbeddingProvider interface, OpenCode Go adapter, templates, versions
packages/ingestion     Source clients, normalization, taxonomy mapping, dedupe, snapshot writer
packages/engine        LanceDB repository, vector/FTS search, RRF, exact tier, filters, popularity
data/catalog           committed normalized snapshot and manifest
eval                   committed evaluation set, runner, and reports
docs                   intent and specification
```

Dependency direction: `schemas` ← everything; `engine` depends on `schemas` and LanceDB; `api` composes `engine` + `embeddings`; `web` talks only to the API. `web` never imports server-side engine or embedding code.

The current Next.js scaffold at the repository root moves under `apps/web`. Existing shadcn/Tailwind setup is reused.

### 7.2 Compatibility and verification gate

Before building on the stack, run a small spike that proves:

1. OpenCode Go accepts `qwen3-embedding-8b` with the subscription key and returns 4096-dimensional vectors.
2. LanceDB opens, stores vectors, runs vector search, creates an FTS index, and returns deterministic filter results under Bun.
3. Next.js and Hono coexist in the workspace and build in the chosen container.

If LanceDB's native modules fail under Bun, keep the architecture and run `apps/api` (and ingestion/eval scripts) on Node inside the container. Do not replace LanceDB or rewrite the engine around another database.

### 7.3 Configuration and secrets

- `OPENCODE_API_KEY` is read only by the API server and ingestion/eval scripts.
- `API_BASE_URL` is public configuration for the web app.
- No secret is prefixed for client exposure. No `.env` file is committed.
- Runtime API paths and model IDs are configuration, with defaults documented.

## 8. API Contract

Base path: `/api`. JSON in/out. All input validated by Zod; malformed input returns `400` with structured details.

### 8.1 `GET /api/books/search`

Query parameters:

| Param | Rules |
|---|---|
| `q` | string; optional only when ≥1 filter is present; trimmed, max 300 chars |
| `mode` | `auto` (default), `lexical`, `semantic` |
| `category` | repeated or comma-separated category slugs |
| `author` | string |
| `yearFrom`, `yearTo` | integer, 1000–current year, `from <= to` |
| `minRating`, `maxRating` | 0–5, `min <= max` |
| `page` | integer ≥ 1, default 1 |
| `limit` | integer 1–50, default 20 |

Response:

```json
{
  "query": "human psychology",
  "mode": "auto",
  "retrievalMode": "hybrid",
  "exactMatch": {
    "status": "not_in_catalog",
    "queryKind": "title",
    "workIds": []
  },
  "results": [
    {
      "book": {
        "id": "ol-OL123W",
        "title": "Example Book",
        "authors": ["Example Author"],
        "description": "Short description...",
        "categories": ["Psychology"],
        "coverUrl": "https://...",
        "rating": 4.2,
        "ratingsCount": 310,
        "publishedYear": 2019
      },
      "similarity": 0.84,
      "matchTypes": ["semantic", "lexical"]
    }
  ],
  "pagination": { "page": 1, "limit": 20, "total": 47, "hasMore": true },
  "filters": {}
}
```

`retrievalMode` is one of `hybrid`, `lexical`, `semantic`, `browse`. `exactMatch.status` is one of `matched`, `not_in_catalog`, `excluded_by_filters`, `not_applicable`. `exactMatch.queryKind` is `title`, `isbn`, or `null`. `similarity` is non-null only when the item came from vector retrieval.

### 8.2 Other endpoints

| Method | Endpoint | Purpose |
|---|---|---|
| `GET` | `/api/books/:id` | Full work record, editions, provenance; `404` if absent |
| `GET` | `/api/books/:id/similar` | Similar works; same filters and pagination; `similarity` on every item; excludes self |
| `GET` | `/api/books/popular` | `limit`, optional `category`; returns `basis` plus items |
| `GET` | `/api/categories` | Category slug, label, count |

Errors use `{ "error": { "code": "...", "message": "...", "details": ... } }`. Upstream embedding failure returns `502` with a retryable code; the web app shows an error state.

## 9. Frontend

### 9.1 Design contract

- **Direction:** editorial/library. Quiet warm neutrals, serif display headings, clean sans body, restrained borders and shadows, real covers as the primary color.
- **Reject:** purple/indigo default palette, decorative gradients, oversized generic SaaS hero, uniformly rounded card grids, fake placeholder content, shadow-heavy chrome.
- **Design system:** Tailwind tokens/shadcn components; consistent spacing and corner-radius scale; no arbitrary pixel styling.
- **Copy:** real catalog data in development; no lorem ipsum.

### 9.2 Pages and flows

**Home `/`** — search-first discovery page.

- Prominent, labeled search bar; submitting navigates to `/search?q=...`.
- Example natural-language queries (clickable) drawn from realistic discovery intents.
- Category navigation linking to `/search?category=<slug>`.
- Popular books section using the labeled rating-based ordering.
- No full-height marketing hero.

**Search `/search`** — shareable results page; URL holds query, mode, filters, page.

- Result header states query/mode, result count in window, and exact-match state.
- `not_in_catalog` exact title: clear notice that the exact book was not found, followed by "Alternatives" using hybrid results.
- `excluded_by_filters`: state that the book exists but is excluded by active filters, with a control to clear filters.
- Result cards show cover/placeholder, title, author, short description, category, rating only when available, and a similarity indicator only when `similarity != null`.
- Mode selector (Auto / Keyword / Meaning). Filters: category, author, year range, rating range. Desktop sidebar; mobile drawer with an accessible trigger and focus management.
- Loading skeletons, empty state ("No books match these filters" + clear filters), API error state with retry, and pagination controls.

**Book detail `/books/[id]`** — full record.

- Large cover, title/subtitle, authors, description, categories and subjects, publisher, publication date, ISBNs, rating/count when available, source and external link, attribution/license.
- Similar books section with similarity scores and the explanatory label.
- `404` state for unknown IDs.

### 9.3 Accessibility and responsiveness

- WCAG 2.2 AA: semantic landmarks, one `h1`, correct heading order, visible focus, keyboard-operable controls, labeled inputs, focus-trapped drawer, status announcements for result counts/loading errors.
- Contrast ratios meet AA; state never conveyed by color alone.
- Works at 320, 768, 1024, and 1440 px. Results and filters remain usable at 320 px.
- Missing covers use a consistent accessible placeholder; missing ratings are omitted, not shown as zero.
- Similarity label copy: "Model similarity — how close this book is to your query in embedding space. It is not a probability or a match percentage." Displayed as a decimal, e.g. `0.84`.

## 10. Evaluation

Evaluation runs independently of the frontend via `bun run eval` against the built LanceDB catalog.

### 10.1 Dataset

- ~60 natural-language discovery queries covering all 15 categories, multi-category topics, and missing-book/alternative scenarios. Each has 3–5 works graded 2 (strong match), 1 (partial), or 0 (not relevant).
- ~20 exact lookups: titles (with/without punctuation/case differences), ISBN-10/ISBN-13, authors.
- ~10 similar-book seed works with manually judged relevant neighbors.

Authored by the implementation agent from catalog metadata and committed under `eval/`. Queries must be written before final tuning and changed only with a recorded reason; no cherry-picking after results.

### 10.2 Comparison and metrics

Run each discovery query in three modes: lexical-only, semantic-only, hybrid (auto without exact match). Report Precision@10, Recall@20, NDCG@10, MRR.

Also report:

- exact title and ISBN top-1 accuracy;
- author lookup quality (intended author's works appear in top 5 ahead of unrelated authors);
- duplicate-edition count in similar results (must be 0);
- manual false-positive review for top semantic/hybrid results.

### 10.3 Pass criteria

- Hybrid NDCG@10 ≥ lexical-only NDCG@10 + 0.10 absolute on discovery queries.
- Semantic retrieval contributes: hybrid does not underperform semantic-only overall on NDCG@10, and at least one discovery scenario is won only with semantic retrieval.
- Exact title and ISBN top-1 accuracy = 100% on the evaluation lookups.
- Author lookups place the intended author's works ahead of unrelated authors on all evaluation cases.
- Zero duplicate editions in similar-book results.
- Manual review is completed and recorded, including known failures.
- If targets are missed, tune within this spec (templates, fusion depth, lexical fields, filters) and rerun; do not weaken the evaluation set.

## 11. Testing Strategy

Framework: `bun test`. Tests colocated with packages (`*.test.ts`) and API contract tests under `apps/api`.

- **Unit:** normalization, ISBN handling, title matching, taxonomy mapping, dedupe, eligibility, templates and versions, RRF math, filter validation, Bayesian popularity, LanceDB distance→similarity semantics.
- **Integration:** LanceDB fixture with vector + FTS indexes; exact tier, filter pre-application, hybrid fusion, similar exclusion, missing-book status, pagination.
- **API contract:** Hono request tests for every endpoint, validation errors, upstream failure mapping.
- **Evaluation:** `bun run eval` fails when pass thresholds are not met; report written to `eval/reports/`.
- **UI verification:** keyboard navigation, 320/768/1024/1440 px layouts, loading/empty/error states, similarity labeling, and accessibility checks against the project's tooling during implementation. Record what was run and what was not.

Critical paths must have tests. No numeric coverage target is set.

## 12. Delivery and Deployment

### 12.1 Local

- `bun install`, then setup command(s) to build embeddings/LanceDB from the committed snapshot.
- `docker compose up --build` starts API and web; API persists/reuses built LanceDB storage; web reaches API via configured URL.
- Container entrypoint builds LanceDB from the committed snapshot when absent, using `OPENCODE_API_KEY`; it fails fast with a clear log if the key is missing.
- README documents requirements, commands, environment variables, data sources, licensing, evaluation, and troubleshooting.

### 12.2 Public

- Target: live public URL.
- Deployment requires the owner to create the hosting account, add the server-side `OPENCODE_API_KEY`, and provide access; the agent prepares Docker/build configuration, deployment instructions, and a walkthrough.
- Hosting must support the web and API containers and a persistent disk/volume or startup build for LanceDB. Choose a free/low-cost provider at deployment time based on what the owner approves.

## 13. Non-Functional Requirements

- TypeScript strict mode; validated boundaries with Zod.
- Modular boundaries as defined in §7; no frontend dependency in the engine.
- Idempotent ingestion and embedding; deterministic snapshot.
- Configurable embedding model, dimensions, templates, and provider.
- Server-side secrets only.
- Structured logging for ingestion, embedding, search failures, and API errors; no keys or query secrets in logs.
- Graceful handling of missing covers/ratings and upstream failures.
- Data source attribution and license retention; honor source terms.
- Accessible, responsive UI.

## 14. Commands

Root workspace scripts (names are the contract; exact runner wiring is implementation detail):

```bash
bun install                  # install workspace dependencies
bun run ingest               # fetch, normalize, dedupe, enrich, write committed snapshot
bun run embed                # build LanceDB and FTS indexes from snapshot + embeddings
bun run dev                  # start API and web for development
bun run build                # build API and web
bun test                     # unit, integration, contract tests
bun run typecheck            # TypeScript checks
bun run lint                 # lint
bun run eval                 # run retrieval evaluation and write report
docker compose up --build    # run web + API locally in containers
```

## 15. Project Structure

```text
apps/
  web/                       Next.js App Router frontend
    app/                     routes: /, /search, /books/[id]
    components/              UI components (cards, filters, states)
    lib/                     API client, formatting (schemas only from packages)
  api/                       Hono app, routes, error mapping
packages/
  schemas/                   Zod contracts, shared types
  embeddings/                provider interface, OpenCode Go adapter, templates
  ingestion/                 sources, normalize, taxonomy, dedupe, snapshot
  engine/                    LanceDB repo, retrieval, fusion, exact tier, popularity
data/catalog/
  books.json                 committed normalized snapshot
  manifest.json              committed provenance/quality summary
eval/
  eval-set.json              committed queries and graded ids
  run.ts                     evaluation runner
  reports/                   generated reports (gitignored or committed per run)
docs/
  intent/book-discovery-mvp.md
  spec/book-discovery-mvp.md
scripts/                     workspace utilities (setup, spike checks)
```

## 16. Code Style

- TypeScript strict; no `any` at module boundaries; parse external input with Zod.
- Prefer composition and small focused modules; engine functions are pure where possible and take injected repositories/providers.
- Named exports; kebab-case files; PascalCase types/components.
- Use project formatter/linter settings.
- Real patterns over prose. Example of the expected boundary style:

```ts
const SearchRequestSchema = z.object({
  q: z.string().trim().max(300).optional(),
  mode: z.enum(["auto", "lexical", "semantic"]).default("auto"),
  category: z.array(z.string()).optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(50).default(20),
});

export async function searchBooks(
  raw: unknown,
  deps: { engine: RetrievalEngine; embeddings: EmbeddingProvider },
): Promise<SearchResponse> {
  const request = SearchRequestSchema.parse(raw);
  // orchestration only; retrieval and embedding stay behind their interfaces
}
```

## 17. Boundaries

- **Always:** validate at API boundaries; run relevant tests before commits; keep secrets server-side; record data provenance; keep engine independent of web; keep evaluation queries and results reproducible; honor source terms.
- **Ask first:** adding a new runtime dependency or data source; changing the embedding model, dimensions, template, or version; changing the data model or dedupe rules; changing the evaluation set after results exist; adding paid infrastructure.
- **Never:** commit secrets or raw API dumps; scrape HTML; let the frontend call embedding providers directly; silently weaken evaluation thresholds; fabricate similarity scores; label rating-based popularity as trending; merge unrelated same-title books.

## 18. Milestones

- **M0 — Compatibility spike:** prove OpenCode Go embedding access and LanceDB vector + FTS under Bun; prove workspace build; apply Node fallback for API if required.
- **M1 — Foundation:** Bun workspace, strict TypeScript, web/api scaffolds, shared schemas, tooling, test runner, commands.
- **M2 — Data acquisition:** source clients, normalization, taxonomy, dedupe, eligibility, enrichment, snapshot + manifest (~2,000 works, quotas met).
- **M3 — Embeddings and storage:** provider adapter, versioned templates, batch embedding, LanceDB table + indexes, idempotent build.
- **M4 — Retrieval engine and API:** exact tier, vector/FTS search, RRF, filters, similar, popular, missing-book handling, unified search and other endpoints, tests.
- **M5 — Frontend:** editorial design system; home, search, detail pages; filters/drawer; all states; accessibility and responsive verification.
- **M6 — Evaluation:** committed evaluation set, runner, baseline comparison, report, tuning, manual false-positive review.
- **M7 — Delivery:** Dockerfiles/Compose, README, licensing docs, verification, public deployment with owner credentials.

## 19. Success Criteria

1. At least 2,000 unique, validated works are in the committed snapshot, meeting category floor and cap (or documented shortfalls).
2. Every eligible work has a stored embedding with model/dimension/input-version metadata.
3. Auto search returns exact title and ISBN matches first and hybrid results otherwise.
4. A missing exact title returns `not_in_catalog` with clearly labeled alternatives.
5. Filters and pagination work across all search modes and similar-book results.
6. Similar-book results exclude the source work and contain zero duplicate editions.
7. Popular books show Bayesian-weighted results labeled as rating-based (or the labeled fallback).
8. Similarity scores are correct per tests, displayed as decimals with a clear non-probability explanation, and never shown for lexical/exact-only results.
9. Evaluation passes the thresholds in §10.3 and reports are committed.
10. Home, search, and detail pages meet the design, responsive, state, and accessibility requirements.
11. `bun test`, typecheck, lint, and build pass.
12. The project runs via Docker Compose using documented instructions; evaluation, ingestion, and embedding commands are documented and reproducible.
13. The public URL is live if owner hosting credentials are provided; otherwise deployment readiness and a walkthrough are complete and the gap is recorded.

## 20. Out of Scope (Deferred)

- Authentication, accounts, user profiles — no personalization in MVP; adds privacy and storage scope.
- Personalized recommendations and reading lists — require user state.
- Reviews, ratings submission, and social features — require accounts and moderation.
- Collaborative filtering — needs user interaction data.
- Multilingual search/embeddings — English-only MVP.
- Full-text copyrighted ebook distribution — legal/scope risk.
- Trending or time-based popularity — no reliable time-series signal.
- Reranking with Qwen3-Reranker or advanced learning-to-rank — future quality work after baseline evaluation.
- Book-to-book knowledge graphs and improved genre classification — future discovery features.
- Large-scale distributed processing, Redis/Kafka/Kubernetes/microservices — unnecessary at ~2,000 works.
- Incremental synchronization/larger catalogs — future scaling.
- Subscriptions or paid product features — not a commercial product.

## 21. Verification Gates, Risks, and Open Questions

**Verification gates (implementation tasks, not scope decisions):**

- OpenCode Go may meter embedding calls separately or change available models; confirm before embedding. If `qwen3-embedding-8b` is unavailable, fall back to another Go embedding model behind the same interface and record the change before evaluation.
- Source terms may restrict storing/redistributing some enriched fields in git; confirm before committing the snapshot and record the outcome in the manifest.
- Google Books quotas/rate limits and Open Library metadata gaps may reduce eligible counts; the manifest records shortfalls.
- Rating fields may be sparse; the popular fallback is already specified.
- Hosting account and secret are owner-supplied at deployment; final public URL depends on them.

**Open questions:** None blocking spec approval. All scope and architecture decisions above are locked.
