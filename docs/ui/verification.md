# UI Verification Log (Task 28)

**Date:** 2026-12-17  
**Scope:** Home `/`, Search `/search`, Book detail `/books/[id]`, and their loading/empty/error/404 states  
**Catalog:** committed dataset loaded into local LanceDB; API + production Next.js server

## 1. Commands Run

| Check | Command | Result |
|---|---|---|
| Unit/component/API tests | `bun test` | 263 pass, 0 fail |
| Type checking | `bun run typecheck` | Pass |
| Linting | `bun run lint` | Pass |
| Production build | `bun run build` | Pass |

## 2. Browser Audit Method

- Browser: Playwright Core `1.66.0` driving cached headless Chromium (`chromium-1259`) at the local production web server with the real local API/catalog.
- Automated accessibility engine: `axe-core 4.14.1` injected into each page context.
- Viewports tested: **320, 768, 1024, 1440 px** width.
- Pages/states covered:
  - Home `/`
  - Search results `/search?category=poetry`
  - Search exact hit `/search?q=Fall%20into%20Darkness&mode=lexical`
  - Missing-title alternatives `/search?q=zzzz%20no%20such%20book&mode=lexical`
  - Empty search `/search`
  - Inline invalid parameters `/search?q=memory&yearFrom=abc`
  - Detail with complete record `/books/ol-OL1000784W`
  - Detail with missing cover/rating `/books/ol-OL16705419W`
  - Unknown book `/books/does-not-exist`
  - Filtered book excluded state and filtered empty results
  - Route error states with the API unavailable
- Checks per page: horizontal overflow (`scrollWidth <= innerWidth`), single `h1`, landmark/heading structure, key interactive states, and axe serious/critical violations.

## 3. Findings and Fixes

### Defect 1 — Non-unique search landmarks on `/search`

- **Found by:** axe-core `landmark-unique` (moderate) on search pages at 320 and 1440 px.
- **Cause:** the header compact search form (`role="search"`) and the page search form (`role="search"`) were both unnamed landmarks.
- **Fix:** added distinct accessible labels:
  - `apps/web/components/site-header.tsx`: `aria-label="Site search"`
  - `apps/web/components/search-form.tsx`: `aria-label={label}` (defaults to “Search the catalog”)
- **Regression test:** `apps/web/components/home-components.test.tsx` asserts both labels.
- **Recheck:** axe search-page violations reduced to **0** at 320 and 1440 px.

### Defect 2 — 320 px horizontal overflow on book detail page

- **Found by:** viewport audit (`document.documentElement.scrollWidth = 323` at 320 px on detail pages with a long license URL).
- **Cause:** long unbroken URL in provenance license text overflowed the provenance list item.
- **Fix:** `apps/web/app/books/[id]/page.tsx`: added `break-words` to provenance entries so long URLs wrap.
- **Recheck:** all tested pages at 320/768/1024/1440 px have `scrollWidth <= innerWidth`; detail missing-fields page is 320/320.

### Defect 3 — Mobile filter drawer covered the overlay at 320 px

- **Found by:** browser overlay-click check at 320 px; the dialog used `w-full` and left no clickable backdrop, causing the overlay click attempt to be intercepted by the dialog.
- **Fix:** `apps/web/components/mobile-filter-drawer.tsx`: changed dialog width to `w-11/12 max-w-sm`, leaving the overlay reachable at 320 px while keeping the panel usable.
- **Recheck:** at 320 px, clicking the backdrop closes the dialog, sets `aria-expanded="false"`, and returns focus to the Filters trigger.

## 4. Keyboard and Focus Verification

- **Home:** first `Tab` focuses **Skip to main content**; the skip link becomes visible and activating it sets `#main` focus on `<main>`. Tab order proceeds through wordmark, primary nav, search input, search button, then example queries. Keyboard Enter in the search input navigates to `/search?q=memory`.
- **Search mode selector:** keyboard Space on the focused **Meaning** radio updates the URL to `mode=semantic`, preserving `q` and `category` and resetting `page`.
- **Filters:** keyboard entry in **Min rating** then Enter on **Apply filters** updates the URL with `minRating=4` while preserving `q`, `mode`, and `category`, and resets `page`.
- **Pagination:** `category=poetry&page=2` renders Previous / Page 2 of 8 / Next; the Next link preserves `category=poetry` and advances to `page=3`. Disabled controls are non-navigable spans with `aria-disabled="true"`.
- **Mobile filter drawer (320 px):**
  - Trigger has `aria-haspopup="dialog"`, `aria-expanded="false"` → `true`, and controls the dialog.
  - Dialog has `role="dialog"`, `aria-modal="true"`, and `aria-labelledby="mobile-filter-drawer-title"`.
  - Initial focus moves to the dialog Close button.
  - Shift+Tab from the first control wraps to the last control inside the dialog; Tab from the last wraps back to the first.
  - Escape closes the dialog, sets `aria-expanded="false"`, and returns focus to the trigger.
  - Clicking the overlay closes the dialog and returns focus to the trigger (verified at 320 px after the width fix).
- **Book detail / 404 / error states:** links, external source links, and buttons are native focusable elements; error boundaries expose retry buttons.

## 5. Responsive Verification (320 / 768 / 1024 / 1440 px)

- No horizontal overflow on any tested page at any of the four widths after the provenance fix.
- Every tested page has exactly one `h1`.
- Search layout switches from the mobile **Filters** trigger below `lg` to the desktop sticky filter sidebar at `lg` and above (verified at 320/768/1024/1440 px).
- Detail layout stacks at mobile widths and uses cover + metadata columns at `md`/desktop; similar books use a 2-column mobile shelf and 3-column shelf at `sm` and above.

## 6. State and Copy Verification

| State | Verified behavior |
|---|---|
| Exact match (`matched`) | Shows **Exact match found**; exact card has **Exact match** tag and no similarity score |
| Missing exact title (`not_in_catalog`) | Shows **Not in catalog** notice followed by **Alternatives** heading |
| Excluded by filters (`excluded_by_filters`) | Shows **Excluded by filters** notice with **Clear filters** link |
| Filtered empty results | Shows **No books match these filters.** with **Clear filters** action |
| Empty `/search` | Shows start prompt to enter a description/title/ISBN/category |
| Invalid params (`400`) | Shows inline **Invalid search parameters** error with **Reset search** action |
| Unknown book ID | Renders **Book not found** 404 page with search/home links |
| Missing rating/cover | Rating omitted, no empty “0 rating” text, accessible cover fallback exposes `role="img"` with `aria-label="Cover not available for Perekonomian Indonesia"` |
| Similar books | Covers/titles/authors/decimals shown with the full explanatory label: “Model similarity — how close this book is to your query in embedding space. It is not a probability or a match percentage.” No `%` shown |
| Loading states | Route `loading.tsx` files present for `/search` and `/books/[id]`; skeleton markup uses `role="status"`, `aria-busy="true"`, and screen-reader labels |
| API failure states | With API pointed at an unavailable port, browser hydration shows **Could not load search results** / **Could not load this book** alerts with **Try again** buttons |

## 7. Axe and Contrast Results

- Axe-core violations after fixes: **0** on home, search (browse/exact), detail, and not-found pages at **320 px** and **1440 px**.
- Token contrast checks (WCAG AA):
  - Ink on paper: **15.45:1**
  - Ink on surface: **16.27:1**
  - Muted text on paper: **6.48:1**
  - Muted text on surface: **6.83:1**
  - Muted text on muted surface: **5.99:1**
  - Primary foreground on primary button: **9.20:1**
  - Destructive text on paper: **6.91:1**
  - Accent/links on paper: **8.73:1**
  - Input border on paper (non-text UI): **3.53:1**
  - Focus ring on paper: **8.73:1**

## 8. What Could Not Be Run / Remaining Manual Checks

- No live screen-reader session (NVDA, JAWS, or VoiceOver) was available in this headless Linux environment; semantics were checked with axe-core and DOM/ARIA inspection instead.
- No cross-browser manual check (Firefox/Safari) was run; Chromium headless was the only browser engine available.
- No physical touch-device test; mobile behavior was verified with Chromium at 320 px and keyboard/pointer automation.
- Owner visual review at Checkpoint K remains pending.
