# UI Design Contract

**Task:** 21 — Study visual references and write the UI design contract  
**Date:** 2026-12-17  
**Status:** Approved by owner (2026-12-17)  
**Source documents:** [Intent](../intent/book-discovery-mvp.md), [Spec §9](../spec/book-discovery-mvp.md)

This contract is the implementation reference for Tasks 22–28. It fixes the visual direction, layout behavior, control patterns, states, and copy conventions for the three core screens so later work does not drift into generic templates.

---

## 1. References Studied

Three product/catalog patterns were reviewed on 2026-12-17 to separate what serves book discovery from what to leave behind.

| Reference | What was studied | What we adopt | What we reject |
|---|---|---|---|
| **Open Library search** (`openlibrary.org/search?q=psychology`) | Dense result list, cover thumbnails, metadata rows, facet sidebar, explicit result count, missing-cover placeholder | Search-first header, always-visible category/facet structure, visible result count, plain metadata hierarchy, graceful fallback when covers are missing | The full archival density (too many subjects, edition links, and actions per row), multi-row badge clutter, and competing top-level search tabs — our catalog is curated and the search is semantic, not an everything-catalog |
| **Stripe Press** (`stripe.press`) | Editorial book presentation: covers as the main color source, quiet typography, restrained navigation, real book metadata, strong type hierarchy | Serif display headings, quiet warm neutrals, cover-first book presentation, generous section spacing, minimal chrome, restraint in navigation | Full-screen cover carousel, commerce/cart controls, dense multimedia blocks, and dark editorial spectacle — we are a free discovery tool, not a storefront |
| **Public library catalog search** (typical BiblioCommons/NYPL-style catalog: query bar, facet rail, numbered results, detail record with editions/provenance) | The separation between browse/search results and a full catalog record; desktop facet rail with mobile disclosure; record detail grouping | Desktop filter rail + mobile filter drawer model, numbered/list-style result rows, record detail organized into metadata, editions, and source/provenance sections | Legacy catalog form density, tiny type, and table-like record dumps — our detail page should read as a well-set book page, not a MARC record |

### Synthesis

The product sits between **a quiet independent bookshop catalog** and **a working library discovery tool**:

- Editorial on the surface: serif display, warm paper, real covers, calm spacing.
- Utilitarian where it matters: URLs hold state, filters are plain and labeled, results are scannable lists, and every empty/loading/error state explains what happened.
- Retrieval honesty is visible in the interface: exact hits are identified, missing titles are called out, similarity is explained as model similarity, and popular is labeled as rating-based.

---

## 2. Visual Direction and Design Tokens

### 2.1 Direction

Editorial/library. Quiet warm neutrals, serif display headings, clean sans body text, restrained 1 px borders, and almost no shadow. Covers supply the color. The interface chrome should feel like paper, ink, and book cloth — not a dashboard.

### 2.2 Color roles (target tokens for Task 22)

Final values must be defined once as CSS custom properties in `apps/web/app/globals.css` and mapped to Tailwind theme tokens; components must not use arbitrary hex/oklch values.

| Role | Intent | Target value |
|---|---|---|
| `background` / paper | Page surface | Warm off-white, approx. `#F7F4ED` |
| `surface` | Inputs, sticky rails, subtle panels | Slightly lighter or darker paper, approx. `#FCFAF5` |
| `foreground` / ink | Primary text | Warm near-black, approx. `#1F1C18` |
| `muted-foreground` | Secondary metadata, descriptions | Warm gray-brown, approx. `#625B51` (must meet contrast on paper) |
| `border` | Dividers, input outlines, card separators | Warm stone, approx. `#D8D0C2` |
| `accent` | Links, active filter state, primary button | Deep book-cloth green or oxblood, approx. `#2F4A46` or `#7A3328` |
| `accent-foreground` | Text on accent | Paper white |
| `focus-ring` | Visible keyboard focus | High-contrast ring based on accent/ink, 2 px offset |
| `destructive` | Error text and retry emphasis | Accessible dark red, not pure red |

Rules:

- No purple/indigo palette. No decorative gradients, mesh backgrounds, glassmorphism, neon glows, or gradient text.
- Do not rely on accent color alone for state; always pair with text, icon, underline, or border style.
- Dark mode is not required by the spec. The existing scaffold's theme toggle is not part of the product; the app ships a single light editorial theme unless the owner asks for dark mode in a later task.

### 2.3 Typography

| Role | Family | Usage |
|---|---|---|
| Display / headings | Serif (e.g., **Source Serif 4** or **Newsreader**) via `next/font` | `h1`, book titles, section headings, editorial notices |
| Body / UI | Clean sans (existing **Geist Sans**) | Body copy, metadata, labels, buttons, filters |
| Data / numeric | Mono (existing **Geist Mono** or **JetBrains Mono**) sparingly | ISBNs, similarity scores, counts where alignment helps |

Scale (tokenized, no arbitrary per-component sizes):

- `h1`: 2rem mobile → 2.75rem desktop, serif, line-height ~1.15.
- `h2` section: 1.375–1.625rem serif.
- Book card title: 1.125–1.25rem serif.
- Body: 0.9375–1rem sans, line-height 1.6.
- Metadata/labels: 0.8125–0.875rem sans; small caps or uppercase tracking only for section eyebrows, not whole sentences.
- Similarity score: decimal in mono or tabular numerals, e.g. `0.84`.

No all-mono body text (the scaffold currently sets `html { font-mono }`; Task 22 must replace that with sans body + serif headings).

### 2.4 Spacing, radius, borders

- Spacing scale based on 4 px steps; page gutters 16 px at 320, 24 px at 768, 32–48 px at 1024/1440. Max content width ~1120–1200 px with a readable results column.
- Radius: small and restrained. Inputs/buttons 4–6 px, panels/covers 2–4 px. No pill-shaped buttons everywhere; no 16–24 px rounded card grid.
- Elevation: borders and spacing do the work. A subtle shadow is allowed only on the mobile drawer/overlay. No shadow-heavy chrome.
- Book covers keep their natural aspect ratio (approx. 2:3), displayed with a thin border or subtle paper edge, not inside heavy card frames.

### 2.5 Iconography

Use the existing Phosphor icon set. Icons are functional only (search, filter, close, chevrons, external link, check), paired with text or an accessible label. No decorative icon rows.

---

## 3. Global Shell

- **Header:** site name/wordmark linking to `/` (serif), primary navigation to Discover (`/`) and Search (`/search`), and a compact search entry on non-home pages that submits to `/search?q=...`. Sticky is optional; if sticky, keep it one line and quiet.
- **Skip link:** first focusable element, jumps to `#main`; visible on focus.
- **Landmarks:** `<header>`, `<nav aria-label="Primary">`, `<main id="main">`, `<footer>`. One `h1` per page.
- **Footer:** short product statement, data source attribution (Open Library / Google Books with links), and a link to how search works or source/licensing copy. No link farms or newsletter forms.
- **No accounts, cart, favorites, or theme toggle** in the MVP chrome.

---

## 4. Screen Contracts

### 4.1 Home `/`

**Job:** Prove immediately that this is a search-first book discovery tool and give visitors three ways in: type a natural-language query, click an example query, or enter through a category.

**Primary action:** Submit the labeled search form → `/search?q=...` (GET form works without JS).

**Hierarchy (top to bottom):**

1. Compact masthead/intro (not a full-height hero): serif `h1` naming the product and one short sentence describing semantic + exact book discovery. No marketing badge row, no illustration blob.
2. Search form: visible `<label>`, large full-width input with descriptive placeholder, attached or adjacent submit button. (`GET` form, `name="q"`, action `/search`.)
3. Example natural-language queries as plain clickable links/text buttons (e.g. “books about memory and attention”, “a novel about a lighthouse keeper”, “introduction to type systems”) drawn from real catalog/discovery intents, not lorem ipsum.
4. Category index: all 15 categories with labels and counts from `/api/categories`, as a typographic index/link grid (not colorful icon cards). Links go to `/search?category=<slug>`.
5. Popular books: section heading plus the rating-based label from the API (`Popular by reader ratings.` or the labeled `most_rated_fallback` copy), and a compact cover-forward shelf/list of real catalog works linking to `/books/[id]`.
6. Quiet explanation strip: exact vs. semantic/meaning search, plus the similarity meaning note if scores appear.

**Required states:**

- Loading/searching is server-rendered; if categories or popular fail independently, that section shows a scoped inline error/fallback while the search form and remaining sections still work.
- Empty categories/popular: omit or show a short “Catalog unavailable” message; never show fake placeholder books.
- API failure for a section: visible but non-blocking error text with retry/reload action.
- No-results behavior lives on `/search`, not home.

**Responsive:**

- 320 px: single column, search input full width with button below or full-width row; examples wrap; categories as 2-column list or stacked text rows; popular as horizontal snap list or 1-column rows.
- 768 px: examples wrap in two lines; categories 3 columns; popular 3–4 covers across.
- 1024/1440 px: centered content column; popular shelf 5–6 covers; category index can use 5 columns.

**Reject on home:** full-height marketing hero, giant centered slogan with abstract gradient, feature-icon cards, fake “trusted by” logos, stock book covers, auth prompts.

---

### 4.2 Search `/search`

**Job:** Answer the query, make the retrieval mode and exact-match situation honest, and let the user refine via shareable URL state.

**Primary action:** Refine or run a search (edit query, change mode, apply filters). Secondary: open a book detail.

**URL state:** `q`, `mode` (`auto` | `lexical` | `semantic`), `category` (repeatable/comma-separated as the API accepts), `author`, `yearFrom`, `yearTo`, `minRating`, `maxRating`, `page`, `limit`. Defaults are omitted or normalized; every change updates the URL, and filter/mode/query changes reset `page` to 1. Reload/back/forward must restore the same view.

**Hierarchy:**

1. Page search bar prefilled with `q`, submit button, and mode selector labeled **Auto / Keyword / Meaning** with plain-language helper text (Auto = exact match first, then meaning + keyword; Keyword = exact + text match; Meaning = semantic only). Keep the API values `auto` / `lexical` / `semantic` in the URL.
2. Result header: query summary, active filters, result count in the retrieval window (labelled as ranked results, not exhaustive catalog count), retrieval mode, and `aria-live="polite"` status for changes.
3. Exact-match notice, only when applicable:
   - `matched`: compact confirmation naming the exact title/ISBN match shown first.
   - `not_in_catalog`: clear notice that the exact title/ISBN was not found in the catalog, followed by a section heading **Alternatives** stating these are meaning/keyword matches, not the requested book.
   - `excluded_by_filters`: notice that the book exists in the catalog but is excluded by the active filters, with a **Clear filters** control.
   - `not_applicable` / browse: no exact notice.
4. Desktop layout ≥1024 px: filter sidebar (~260 px) + results column. Below 1024 px: filters collapse behind a **Filters** trigger opening the mobile drawer; active filter summary remains visible.
5. Results as editorial rows (one column), not a uniform card grid: cover/placeholder at left (approx. 72–96 px wide), then serif title link to `/books/[id]`, authors, 2–3 line description clamp, category label(s), rating only when present (`4.2 ★ · 310 ratings` style with text labels), and similarity indicator only when `similarity != null`. Exact hits may carry a small text tag **Exact match**. Do not show similarity for exact/lexical-only results.
6. Pagination: Previous/Next with current page and window info, preserving all query/filter/mode params. Disable unavailable controls with `aria-disabled` and no navigation.
7. Active filter chips/clear-all summary near results header so mobile users can see applied filters without opening the drawer.

**Controls and labels:**

- Search input has a persistent visible label (or visually hidden label if design uses a search landmark, but still programmatically labeled). Max 300 chars mirrors API.
- Mode selector: accessible segmented radio group or labeled select; not icon-only. Helper copy explains the modes.
- Filters: category (multi-select/checkboxes, labels + counts), author (text input), publication year from/to (numeric inputs), rating min/max (0–5, numeric or step controls). Use API parameter names in URL.
- Mobile drawer: modal dialog semantics (`role="dialog"`, `aria-modal`), focus trap, Escape and overlay close, focus returns to trigger, Apply/Clear actions. Works at 320 px without horizontal scroll.
- Clear filters control resets all filters while preserving `q` and `mode`.

**Required states:**

- Loading: route `loading.tsx` with skeleton rows matching the result-row layout (cover block, title line, author line, description lines), plus `aria-busy`/status text.
- Empty after filters: “No books match these filters.” with a **Clear filters** action; if the query itself is too narrow, offer to try Keyword/Meaning or remove filters without implying catalog failure.
- Invalid params: API `400` handled as an inline error explaining the invalid field when known; do not crash.
- API error/502: alert state with plain message and **Retry** action; preserve URL state.
- Missing cover: consistent accessible placeholder with book title (not broken image icon).
- Missing rating: omit rating entirely (never show 0 or “no rating” clutter).
- Browse/filter-only mode (`q` absent, filter present): header explains these are filtered results ordered by popularity, not a semantic query.

**Responsive:**

- 320 px: single column, filter trigger full-width or inline in header, rows stack cover + text (cover ~64 px), pagination wraps, no horizontal overflow.
- 768 px: single column with wider rows and filter trigger; results max width readable.
- 1024/1440 px: filter sidebar + main results column; comfortable line lengths (~60–75 chars).

**Reject on search:** uniform rounded SaaS card grids, hidden filter state that only exists in client memory, purple “AI magic” mode toggles, unexplained percentage similarity, endless scroll without page state, decorative gradients behind results.

---

### 4.3 Book detail `/books/[id]`

**Job:** Present the full catalog record honestly — metadata, provenance, editions, and semantic neighbors — and let the reader move to a similar book.

**Primary action:** Open a similar book or the external source record. Secondary: go back to results (preserving browser history/URL).

**Hierarchy:**

1. Breadcrumb/back link to search or home (history-aware behavior without breaking direct visits).
2. Book header: large cover (approx. 220–300 px wide, 2:3) with accessible fallback; title (`h1`, serif), subtitle if present, authors, category labels, rating/ratings count only when available, publication year/publisher.
3. Description: readable measure (~65 chars), preserved paragraphs, no truncation on the detail page.
4. Metadata block: publisher, publication date/year, language, ISBN-10/ISBN-13 lists, subjects/keywords (show meaningful subset; avoid giant tag cloud), editions list (title if different, publisher, date, ISBNs, cover/fallback, source link).
5. Source and provenance block: primary source + external link, `${sourceUrl}`, attribution and license text when present, per-field provenance summary in plain language. Never expose secrets/internal paths.
6. Similar books section: heading, explanatory label, and a shelf/list of works with cover/placeholder, title, authors, decimal similarity (`0.84`), and match context. Every item links to `/books/[id]`. Similarity is shown only here (and in search semantic results) because it is always vector-based here.
7. Similarity explanation copy (exact required meaning): “Model similarity — how close this book is to your query in embedding space. It is not a probability or a match percentage.” On the detail page, adapt “your query” to “this book” if needed while keeping the non-probability/non-percentage statement. Display as decimal.

**Required states:**

- Loading (`loading.tsx`): skeleton for cover/title/metadata/similar shelf.
- Unknown ID: `not-found.tsx` 404 page with clear message and link back to search/home; no stack traces.
- API/upstream error: route error state with retry, preserving the book URL.
- Optional fields missing (subtitle, cover, rating, ratings count, publisher, ISBNs, subjects, editions, attribution): omit cleanly with no “N/A” clutter and no zero values. Missing editions section is omitted or shows a short “No edition records available.”
- Similar empty/failure: show a scoped inline message within the similar section; never fabricate neighbors or break the page.
- Owner review note: display source attribution/license as supplied by the catalog; do not invent license text.

**Responsive:**

- 320 px: single column; cover centered or full-width max ~200 px; metadata stacks; long ISBN/tag lists wrap; similar items as vertical rows.
- 768 px: cover + header side by side where space allows, description below.
- 1024/1440 px: two-column top section (cover left ~280 px, header/description right), metadata sections below; similar shelf multi-column/row.

**Reject on detail:** dashboard-style key-value tables, giant gradient hero behind the cover, noisy subject tag clouds, unlabeled numeric similarity, fake reviews/recommendation prose, promotional CTAs.

---

## 5. Shared Component Contracts

- **BookCover:** renders cover image when URL exists; otherwise an accessible placeholder with the book title and a neutral cloth/paper pattern. Decorative covers use empty/appropriate alt; linked covers inherit the link label or use `alt=""` when the adjacent title is the accessible link.
- **BookCard / result row:** shows only real fields. Rating only when `rating` exists; similarity only when `similarity != null`; no fabricated scores or descriptions. Title is the link to `/books/[id]`.
- **SimilarityIndicator:** displays decimal value (e.g. `0.84`) with visible label “Model similarity” and an accessible explanation (tooltip/disclosure/inline copy) including “not a probability or a match percentage.” Never `%`.
- **ExactMatchNotice:** renders `matched`, `not_in_catalog` with **Alternatives**, `excluded_by_filters` with **Clear filters**, and nothing for `not_applicable`.
- **States:** loading skeletons with status semantics and `aria-busy`; empty states with next action; error alerts (`role="alert"`) with retry; inline section errors do not take down unrelated sections.
- **Pagination / filter controls:** share one URL-state helper/pattern so filter, mode, query, page changes remain consistent and back/forward safe.
- **Popular label:** must come from API `basis`: `bayesian_rating` → “Popular by reader ratings.”; `most_rated_fallback` → explicit fallback label such as “Most rated books (popular rating data is limited).” Never “trending” or time-based language.

---

## 6. Accessibility and Responsive Rules

- WCAG 2.2 AA target across all three pages.
- Semantic landmarks, one `h1` per page, logical heading order.
- All interactive elements reachable and operable by keyboard; visible focus ring on every interactive element; no keyboard traps.
- Mobile filter drawer follows dialog/APG pattern: initial focus, focus trap, Escape close, overlay close, focus return to trigger.
- Labels on every input; errors linked with `aria-describedby`; status changes (result counts, loading, errors) announced via appropriate live regions.
- State never conveyed by color alone (similarity, exact tags, alerts include text/icons/weight).
- Contrast: body text ≥4.5:1, large text ≥3:1, UI controls/focus ≥3:1 on paper/surface backgrounds.
- 320, 768, 1024, 1440 px verified with no horizontal scrolling at 320; tap targets ≥44×44 px where practical.
- Use real catalog data in development; no lorem ipsum, fake ratings, or stock covers.

---

## 7. Patterns Explicitly Rejected

- Purple/indigo default shadcn/AI palette and “AI” sparkle motifs.
- Decorative gradients, mesh backgrounds, glass cards, glow shadows, gradient text.
- Full-height generic SaaS hero or centered marketing slogan page.
- Uniform rounded card grid with hover-lift shadows for book results.
- Shadow-heavy chrome, oversized rounded corners, pill buttons everywhere.
- Fake placeholder content, stock book covers, invented ratings or similarity values.
- Displaying similarity as a percentage, probability, or “match score”.
- Calling rating-based popularity “trending”.
- Hiding state in client-only storage; URL must carry query/mode/filters/page.
- Dense legacy catalog tables or raw metadata dumps on the detail page.

---

## 8. Task 21 Acceptance and Review

- [x] 2–3 references reviewed; hierarchy, density, controls, responsive rules, and states recorded in this contract.
- [x] Each screen contract states its job, primary action, required states, and patterns to reject.
- [x] Owner reviews this design contract before visual implementation (Tasks 22–28).

**Owner review checklist:**

1. Approve editorial/library direction and warm-neutral palette targets.
2. Approve serif display + sans body typography (including replacing the scaffold's mono body).
3. Approve list-style result rows and cover-forward shelves instead of card grids.
4. Approve mobile filter drawer and desktop sidebar interaction model.
5. Confirm no dark-mode requirement for the MVP.
6. Confirm the screen priorities, copy conventions (Auto / Keyword / Meaning; similarity decimal copy; rating-based popular labels), and rejected patterns.
