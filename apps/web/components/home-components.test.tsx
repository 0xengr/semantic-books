import { describe, expect, it, mock } from "bun:test"
import { renderToStaticMarkup } from "react-dom/server"

import type { BookSummary, Category } from "@semantic-books/schemas"

import { CategoryNav } from "./category-nav"
import { PopularBooks, popularBasisLabel } from "./popular-books"
import { SearchForm } from "./search-form"

const categories: Category[] = [
  { slug: "technology", label: "Technology", count: 240 },
  { slug: "poetry", label: "Poetry", count: 104 },
]

const popularBook: BookSummary = {
  id: "ol-OL1W",
  title: "The Unquiet Mind",
  authors: ["Ada Reader"],
  description: "A careful look at memory and attention.",
  categories: ["Psychology"],
  rating: 4.2,
  ratingsCount: 310,
  publishedYear: 2019,
}

describe("SearchForm", () => {
  it("renders a labeled GET search form targeting /search", () => {
    const html = renderToStaticMarkup(<SearchForm />)

    expect(html).toContain('action="/search"')
    expect(html).toContain('method="get"')
    expect(html).toContain('aria-label="Search the catalog"')
    expect(html).toContain('for="search-query"')
    expect(html).toContain('id="search-query"')
    expect(html).toContain('name="q"')
    expect(html).toContain("Search the catalog")
    expect(html).toContain('type="submit"')
  })

  it("preserves an initial query", () => {
    const html = renderToStaticMarkup(
      <SearchForm id="page-search" defaultValue="memory and attention" />
    )

    expect(html).toContain('id="page-search"')
    expect(html).toContain('value="memory and attention"')
  })

  it("labels the header search landmark distinctly from the page search", async () => {
    mock.module("next/navigation", () => ({
      usePathname: () => "/search",
      useRouter: () => ({ push: () => {} }),
      useSearchParams: () => new URLSearchParams(),
    }))
    const { SiteHeader } = await import("./site-header")
    const html = renderToStaticMarkup(<SiteHeader />)

    expect(html).toContain('role="search"')
    expect(html).toContain('aria-label="Site search"')
  })
})

describe("CategoryNav", () => {
  it("renders category links with counts", () => {
    const html = renderToStaticMarkup(<CategoryNav categories={categories} />)

    expect(html).toContain('aria-label="Browse by category"')
    expect(html).toContain('href="/search?category=technology"')
    expect(html).toContain("Technology")
    expect(html).toContain("240")
    expect(html).toContain('href="/search?category=poetry"')
    expect(html).toContain("Poetry")
  })

  it("renders an unavailable message when no categories exist", () => {
    const html = renderToStaticMarkup(<CategoryNav categories={[]} />)

    expect(html).toContain("Categories are not available right now.")
  })
})

describe("PopularBooks", () => {
  it("labels rating-based popularity and links to book details", () => {
    const html = renderToStaticMarkup(
      <PopularBooks basis="bayesian_rating" items={[popularBook]} />
    )

    expect(html).toContain("Popular by reader ratings.")
    expect(html).toContain('href="/books/ol-OL1W"')
    expect(html).toContain("The Unquiet Mind")
    expect(html).toContain("Ada Reader")
    expect(html).not.toContain("trending")
  })

  it("uses an honest label for the sparse-rating fallback", () => {
    expect(popularBasisLabel("bayesian_rating")).toBe(
      "Popular by reader ratings."
    )
    expect(popularBasisLabel("most_rated_fallback")).toContain(
      "Most rated books"
    )
    expect(popularBasisLabel("most_rated_fallback")).not.toContain("trending")
  })

  it("renders an empty message instead of fake books", () => {
    const html = renderToStaticMarkup(
      <PopularBooks basis="bayesian_rating" items={[]} />
    )

    expect(html).toContain("Popular books are not available right now.")
  })
})
