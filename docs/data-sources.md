# Data Sources, Provenance, and Licensing

The committed catalog snapshot is built only from the documented public APIs below. This document records what is in the snapshot, how it was acquired, and the attribution/licensing terms retained with the data. It is an engineering record, not legal advice; re-check the linked terms before redistributing data or adding sources.

## Sources and terms

| Source | Role in snapshot | Documented API | Recorded license/terms | Attribution |
|---|---|---|---|---|
| **Open Library** | Canonical source for work identity, titles, authors, subjects, ISBNs, editions, publication metadata, and available covers | https://openlibrary.org/developers/api | Open Library data: Internet Archive asserts no new copyright (https://openlibrary.org/developers/licensing) | Open Library / Internet Archive |
| **Google Books** | Optional enrichment for missing descriptions, categories, publishers, covers, ratings, and ratings counts | https://developers.google.com/books | Google Books API metadata: subject to Google Books Terms of Service (https://developers.google.com/books/terms) | Google Books |

Source terms were recorded as checked on **2026-12-17** in `packages/ingestion/src/licensing.ts` and in `data/catalog/manifest.json`.

### Current snapshot source status

The committed snapshot is **2,000 works, all primary-sourced from Open Library**. Google Books enrichment was attempted but aborted after one upstream failure; the manifest records `enrichment.upstreamFailures: 1`, `googleEnrichedWorks: 0`, and `provenanceEntriesBySource.google_books: 0`. No Google Books fields are currently present in committed records (`fieldsInSnapshot: []` for Google Books in the licensing record).

## What is committed

- `data/catalog/books.json` — normalized, deduplicated, eligible `Work` records with per-work provenance and edition metadata.
- `data/catalog/manifest.json` — counts, quota/category coverage, rejection reasons, enrichment status, source/licensing records, provenance totals, and SHA-256 checksum of `books.json`.
- `data/catalog/embedding-manifest.json` — embedding model/dimensions/template versions and checksums for the built index.
- `eval/eval-set.json` — frozen evaluation queries and graded judgments.

Raw API responses are cached under `.cache/raw/` and are **not committed**. LanceDB storage and vectors live under `.data/lancedb/` and are **generated, not committed**. `.gitignore` enforces both.

### Snapshot summary

| Metric | Value |
|---|---:|
| Selected works | 2,000 |
| Eligible unique works before quota selection | 3,571 |
| Rejected ineligible works | 2,050 (manifest by-reason breakdown: 2,046 missing description, 9 missing author) |
| Primary category floor / cap | 100 per category / 12% cap (observed 6.7%) |
| Category shortfalls | 0 across all 15 categories (each selected 133–134) |
| Works with title, valid author, description, category-or-subject | 2,000 / 2,000 each |
| Works with provenance, source URL, license, attribution | 2,000 / 2,000 each |
| Cover URL present | 1,977 |
| ISBN-10 / ISBN-13 present | 1,984 / 1,987 |
| Rating and ratings count present | 1,685 |
| Popular-eligible (rating + ratings count, minimum 10 ratings) | 685 |
| Editions metadata present | 2,000 per work |

The exact values and checksum are authoritative in `data/catalog/manifest.json`.

## Acquisition and processing rules

- **Documented JSON APIs only; no HTML scraping.** Open Library search/works/editions JSON endpoints and Google Books Volumes API are used through `packages/ingestion`.
- **Caching, rate limiting, and retries.** HTTP responses are cached by source/URL under `.cache/raw/` and reused on reruns. The shared HTTP client sends `User-Agent: semantic-books/0.1 (book discovery ingestion)`, rate-limits requests (defaults: Open Library 1,000 ms; Google Books 200 ms), and retries retryable `429`/`5xx` responses with bounded exponential backoff (250 ms → 5 s).
- **Normalization.** HTML is stripped/whitespace normalized; source subjects/categories are mapped deterministically onto the 15-category taxonomy (primary category first, max 3 categories); keywords are derived and deduplicated; ISBNs are normalized.
- **Eligibility.** A work requires a non-empty title, at least one author, a non-empty description, and at least one category or subject. Cover, rating, ISBN, publisher, publication date, and other extras remain optional with graceful fallbacks. Ineligible records are rejected with reasons and never padded into quota slots.
- **Deduplication.** Match precedence is ISBN-13 → ISBN-10 → Open Library work ID → normalized title + author, with conflict protection so unrelated same-title works are not merged. One `Work` record carries all editions as metadata so editions cannot appear as separate recommendations.
- **Quota selection.** Selection targets 2,000 works across the 15 seed categories with a floor of ~100 per category and a ~12% category-share cap. Any shortfall is documented in the manifest rather than hidden.
- **Cover handling.** Only cover URLs/metadata are stored; no cover image binaries or book full text are fetched or committed.

## Provenance retained in each record

Every work records:

- `source` and optional `sourceUrl`, `license`, and `attribution`.
- `provenance[]`: source name, source ID, source URL, fields contributed by that source, and license/attribution when available.
- `editions[]`: per-edition ISBNs, publisher/date/cover metadata, source, and source URL.

The API detail page and `GET /api/books/:id` expose this provenance so readers can see where metadata came from and follow source links.

## Reproducing or inspecting the snapshot

```bash
# Inspect committed snapshot/manifest validity and quota/required-field checks
bun run validate:snapshot

# Re-run live ingestion from documented APIs (cached raw responses under .cache/raw)
bun run ingest --mode live

# Use only previously cached responses (fails on cache misses; no network)
bun run ingest --mode cache

# Validate pipeline behavior against a fixture without touching the snapshot
bun run ingest --mode fixture --fixture <fixture.json> --dry-run
```

Ingestion writes `books.json` and `manifest.json` atomically under `data/catalog/` (unless `--dry-run`), and preserves the existing manifest timestamp on reruns unless `--timestamp` is supplied. A changed snapshot requires re-running `bun run embed` (and review of the frozen evaluation set before changing any judgments) before evaluating or serving.

## Licensing and compliance checklist

- Keep the per-work `license`, `attribution`, and `provenance` fields intact in any copy or display of the catalog.
- Do not commit raw API responses, cached payloads, or secrets.
- Do not scrape HTML pages or bypass source rate limits.
- Confirm the current Open Library and Google Books terms before redistributing enriched fields or adding a new source/field; source changes require owner approval per spec §17.
- When Google Books enrichment succeeds in a future run, the manifest should record the contributed fields and retain the Google Books attribution/terms alongside Open Library provenance.
