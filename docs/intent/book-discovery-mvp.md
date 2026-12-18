# Intent: Book Discovery & Recommendation Engine (MVP)

**Status:** Confirmed  
**Confirmed:** 2026-12-16  
**Companion spec:** [Technical Specification v2.0](../spec/book-discovery-mvp.md)

## Statement of Intent

- **Outcome:** An open-source semantic book discovery app — natural-language search, exact lookup, similar-book recommendations, filters — that is genuinely usable and showcases strong recommendation engineering.
- **Users:** Employers and developers evaluating the engineering, and readers using it for free to find books.
- **Why now:** A portfolio project that proves you can take recommendation engineering end to end, not a commercial product.
- **Hero:** Retrieval quality, proven with a reproducible evaluation. UI polish, architecture, and documentation support that claim.
- **Success:** A live, usable app; a clean, runnable repo; and evaluation data showing hybrid search clearly beats keyword-only search while exact lookups stay reliable.
- **Constraint:** Open source and free with no accounts; English-language catalog; ~2,000 works from public sources; embedding model accessed through an OpenCode Go subscription; no hard deadline and no fixed absolute retrieval score.
- **Out of scope:** Subscriptions, authentication, profiles, personalization, social features, reviews, multilingual search, copyrighted ebook distribution, distributed infrastructure, collaborative filtering, and trending calculations.

## Who Does the Work

The implementation agent builds and runs the ingestion pipeline, acquires the data through documented public APIs, normalizes and enriches it, generates embeddings, and commits the cleaned catalog snapshot. The project owner does not supply scraped data. For public deployment, the project owner creates the hosting account and supplies the API secret; the agent prepares the deployment and walks through it.

## Locked Decisions

### Data

- Open Library is the canonical source for work identity, authors, subjects, and ISBNs.
- Google Books enriches missing descriptions, categories, publishers, and covers, and supplies ratings and rating counts where available.
- Only documented APIs and bulk datasets are used; no website HTML scraping.
- Target catalog: ~2,000 validated works, balanced across the 15 seed categories, with a floor of ~100 per category and a dominance cap of ~12% per primary category.
- A work is eligible only with title, at least one author, a non-empty description, and at least one category or subject. Cover, rating, ISBN, and publisher remain optional with graceful fallbacks.
- Deduplication order: ISBN-13 → ISBN-10 → Open Library work ID → normalized title + author. Unrelated same-title books are never merged.
- One searchable record and one embedding per work. Editions are attached metadata so duplicate editions cannot appear as separate recommendations.
- The cleaned catalog snapshot, evaluation set, and provenance manifests are committed. Raw API responses, vectors, and LanceDB files are generated and kept out of git.

### Embeddings and storage

- Primary model: `qwen3-embedding-8b` through OpenCode Go, behind an embedding-provider interface.
- Embedded document text: title, subtitle, authors, categories, subjects, keywords, and capped description. Missing fields are skipped. Ratings, dates, ISBNs, covers, and IDs are never embedded.
- Queries use the model's recommended instruction format; documents use the plain labeled template. Both templates carry versions.
- Vectors are full 4096 dimensions, L2-normalized, stored in LanceDB, and compared with cosine distance. The distance-to-similarity conversion is verified by test.
- Similarity is displayed as a model relevance signal, never as a probability or as "percent identical."
- Embeddings are generated during ingestion and reused; they are never regenerated per search request.

### Retrieval

- Auto mode checks exact normalized title and ISBN first, then hybrid retrieval.
- Hybrid retrieval combines LanceDB vector search and LanceDB BM25 full-text search (top ~50 each) using Reciprocal Rank Fusion with k = 60.
- Metadata filters are applied before retrieval.
- Exact-tier priority applies to title and ISBN. Author and publisher use lexical search with exact matches boosted within the lexical list.
- Relevance dominates ranking. Ratings and review counts only break ties.
- A missing exact title produces an explicit "not in catalog" state and clearly labeled semantic alternatives.
- "Popular" uses a Bayesian-weighted rating with a minimum rating count, labeled as rating-based, never "trending," with a labeled fallback if data is sparse.
- Similar-book search uses the selected work's stored embedding, excludes the work itself, respects filters, and returns semantic neighbors.

### Architecture and API

- Bun workspace monorepo: `apps/web` (Next.js App Router), `apps/api` (Hono), and shared packages for schemas, embeddings, ingestion, and the retrieval engine.
- Core stack: Bun, TypeScript, Next.js, Hono, LanceDB, Zod, `bun test`, Tailwind/shadcn.
- One unified search endpoint: `GET /api/books/search?q=&mode=auto|lexical|semantic&filters&page&limit`. Additional endpoints: book details, similar books, popular books, categories.
- API responses identify the retrieval mode, exact-match status, results, and pagination.
- Embedding credentials remain server-side.
- Before building on the stack, verify OpenCode Go embedding access and LanceDB compatibility with Bun. If LanceDB native modules fail under Bun, keep the architecture and run the API on Node inside the container rather than replacing LanceDB.

### Interface

- Editorial/library direction: quiet warm neutrals, serif display type, clean sans body, covers supply the color. No purple-gradient AI look, generic SaaS hero, or stock card grid.
- Three core pages: search-first home (`/`), shareable search results (`/search`), book detail with similar books (`/books/[id]`).
- Mobile filters live in a drawer; results and state are shareable through the URL.
- Loading skeletons, empty states, error states, keyboard accessibility, and responsive layouts at 320/768/1024/1440 px are required.
- Similarity appears only where meaning-based retrieval produced it, with a clear explanation of what the number means.

### Evaluation and delivery

- Committed evaluation set: ~60 graded natural-language discovery queries, ~20 exact title/ISBN/author lookups, and ~10 similar-book seed checks, authored from the catalog by the agent.
- Compare keyword-only, semantic-only, and hybrid search with Precision@10, Recall@20, NDCG@10, MRR, exact-match accuracy, duplicate-edition count, and manual false-positive review.
- Pass bar: hybrid beats keyword-only by at least ~0.10 NDCG@10 absolute on discovery queries, semantic retrieval contributes, exact lookups remain accurate, and similar results contain zero duplicate editions.
- Local delivery uses Docker Compose with documented commands. Public delivery targets a live URL; the owner creates the hosting account and supplies the secret.
