import { describe, expect, it, mock } from "bun:test"
import { renderToStaticMarkup } from "react-dom/server"

let currentSearch =
  "q=memory&mode=semantic&category=poetry&page=2&author=Ada"
const pushedHrefs: string[] = []

mock.module("next/navigation", () => ({
  useRouter: () => ({
    push: (href: string) => pushedHrefs.push(href),
  }),
  useSearchParams: () => new URLSearchParams(currentSearch),
  usePathname: () => "/search",
}))

const { ActiveFilterSummary, SearchFilters } = await import("./search-filters")
const { MobileFilterDrawer } = await import("./mobile-filter-drawer")
const { Pagination } = await import("./pagination")
const { SearchModeSelect } = await import("./search-mode-select")

const categories = [
  { slug: "poetry", label: "Poetry", count: 104 },
  { slug: "science", label: "Science", count: 210 },
]

describe("SearchModeSelect", () => {
  it("renders a labeled radio group with Auto, Keyword, and Meaning options", () => {
    currentSearch = "q=memory&mode=semantic&category=poetry&page=2"
    const html = renderToStaticMarkup(<SearchModeSelect value="semantic" />)

    expect(html).toContain("Search mode")
    expect(html).toContain('type="radio"')
    expect(html).toContain('name="mode"')
    expect(html).toContain('value="auto"')
    expect(html).toContain('value="lexical"')
    expect(html).toContain('value="semantic"')
    expect(html).toContain("Auto")
    expect(html).toContain("Keyword")
    expect(html).toContain("Meaning")
    expect(html).toContain("Exact match first")
  })
})

describe("SearchFilters", () => {
  it("renders labeled controls using API parameter names and current filter values", () => {
    currentSearch =
      "q=memory&mode=semantic&category=poetry&page=2&author=Ada&yearFrom=1990&minRating=4"
    const html = renderToStaticMarkup(
      <SearchFilters
        idPrefix="sidebar"
        categories={categories}
        filters={{
          category: ["poetry"],
          author: "Ada",
          yearFrom: 1990,
          minRating: 4,
        }}
      />
    )

    expect(html).toContain('for="sidebar-category-poetry"')
    expect(html).toContain('id="sidebar-category-poetry"')
    expect(html).toContain('name="category"')
    expect(html).toContain('name="author"')
    expect(html).toContain('id="sidebar-author"')
    expect(html).toContain('value="Ada"')
    expect(html).toContain('name="yearFrom"')
    expect(html).toContain('value="1990"')
    expect(html).toContain('name="yearTo"')
    expect(html).toContain('name="minRating"')
    expect(html).toContain('name="maxRating"')
    expect(html).toContain("Apply filters")
    expect(html).toContain("Clear filters")
    expect(html).toContain('name="q"')
    expect(html).toContain('name="mode"')
  })
})

describe("ActiveFilterSummary", () => {
  it("summarizes active filters with category labels and a clear link", () => {
    const html = renderToStaticMarkup(
      <ActiveFilterSummary
        filters={{
          category: ["poetry"],
          author: "Ada",
          yearFrom: 1990,
          yearTo: 2000,
          minRating: 4,
        }}
        categories={categories}
        clearFiltersHref="/search?q=memory"
      />
    )

    expect(html).toContain("Active filters")
    expect(html).toContain("Poetry")
    expect(html).toContain("Author: Ada")
    expect(html).toContain("Years: 1990–2000")
    expect(html).toContain("Rating: 4+")
    expect(html).toContain('href="/search?q=memory"')
    expect(html).toContain("Clear filters")
  })
})

describe("MobileFilterDrawer", () => {
  it("renders an accessible trigger and keeps the dialog closed initially", () => {
    currentSearch = "q=memory&mode=auto&category=poetry"
    const html = renderToStaticMarkup(
      <MobileFilterDrawer
        filters={{ category: ["poetry"] }}
        categories={categories}
        activeFilterCount={1}
      />
    )

    expect(html).toContain('aria-haspopup="dialog"')
    expect(html).toContain('aria-expanded="false"')
    expect(html).toContain("Filters")
    expect(html).toContain("1")
    expect(html).not.toContain('role="dialog"')
  })
})

describe("Pagination", () => {
  it("builds previous and next links preserving query, mode, and filters", () => {
    currentSearch =
      "q=memory&mode=semantic&category=poetry&page=2&limit=20"
    const html = renderToStaticMarkup(
      <Pagination
        pagination={{ page: 2, limit: 20, total: 45, hasMore: true }}
      />
    )

    expect(html).toContain('aria-label="Pagination"')
    expect(html).toContain("Page 2 of 3")
    const params = html.match(/href="([^"]+)"/g) ?? []
    expect(params.some((href) => href.includes("page=1"))).toBe(true)
    expect(params.some((href) => href.includes("page=3"))).toBe(true)
    expect(
      params.every(
        (href) =>
          href.includes("q=memory") &&
          href.includes("mode=semantic") &&
          href.includes("category=poetry")
      )
    ).toBe(true)
  })

  it("renders disabled controls without navigation on the first and last page", () => {
    currentSearch = "q=memory&page=1"
    const firstPage = renderToStaticMarkup(
      <Pagination
        pagination={{ page: 1, limit: 20, total: 45, hasMore: true }}
      />
    )
    expect(firstPage).toContain('aria-disabled="true"')
    expect(firstPage).not.toContain("page=0")

    const lastPage = renderToStaticMarkup(
      <Pagination
        pagination={{ page: 3, limit: 20, total: 45, hasMore: false }}
      />
    )
    expect(lastPage).toContain('aria-disabled="true"')
    expect(lastPage).not.toContain("page=4")
  })
})
