import { describe, expect, it } from "bun:test"
import { renderToStaticMarkup } from "react-dom/server"

import type { SearchResponse } from "@semantic-books/schemas"

import { ExactMatchNotice } from "./exact-match-notice"
import { SearchResults } from "./search-results"

const baseResponse: SearchResponse = {
  query: "memory",
  mode: "auto",
  retrievalMode: "hybrid",
  exactMatch: {
    status: "not_in_catalog",
    queryKind: "title",
    workIds: [],
  },
  results: [
    {
      book: {
        id: "ol-OL1W",
        title: "The Unquiet Mind",
        authors: ["Ada Reader"],
        description: "A careful look at memory and attention.",
        categories: ["Psychology"],
        rating: 4.2,
        ratingsCount: 310,
      },
      similarity: 0.84,
      matchTypes: ["semantic", "lexical"],
    },
  ],
  pagination: { page: 1, limit: 20, total: 1, hasMore: false },
  filters: {},
}

describe("ExactMatchNotice", () => {
  it("renders a matched notice", () => {
    const html = renderToStaticMarkup(
      <ExactMatchNotice
        exactMatch={{
          status: "matched",
          queryKind: "title",
          workIds: ["ol-OL1W"],
        }}
      />
    )

    expect(html).toContain("Exact match found")
  })

  it("renders a clear not-in-catalog notice that labels results as alternatives", () => {
    const html = renderToStaticMarkup(
      <ExactMatchNotice exactMatch={baseResponse.exactMatch} />
    )

    expect(html).toContain("Not in catalog")
    expect(html).toContain("alternatives")
  })

  it("renders an excluded-by-filters notice with a clear-filters link", () => {
    const html = renderToStaticMarkup(
      <ExactMatchNotice
        exactMatch={{
          status: "excluded_by_filters",
          queryKind: "title",
          workIds: [],
        }}
        clearFiltersHref="/search?q=memory"
      />
    )

    expect(html).toContain("Excluded by filters")
    expect(html).toContain('href="/search?q=memory"')
    expect(html).toContain("Clear filters")
  })

  it("renders nothing when not applicable", () => {
    const html = renderToStaticMarkup(
      <ExactMatchNotice
        exactMatch={{
          status: "not_applicable",
          queryKind: null,
          workIds: [],
        }}
      />
    )

    expect(html).toBe("")
  })
})

describe("SearchResults", () => {
  it("labels missing-title results as Alternatives with mode and count header", () => {
    const html = renderToStaticMarkup(
      <SearchResults response={baseResponse} clearFiltersHref="/search" />
    )

    expect(html).toContain("Not in catalog")
    expect(html).toContain("Alternatives")
    expect(html).toContain("Auto")
    expect(html).toContain("Hybrid")
    expect(html).toContain("1 ranked result")
    expect(html).toContain("Page 1 of 1")
    expect(html).toContain("The Unquiet Mind")
    expect(html).toContain("0.84")
    expect(html).toContain('href="/books/ol-OL1W"')
  })

  it("does not show similarity for exact or lexical-only hits", () => {
    const exactResponse: SearchResponse = {
      ...baseResponse,
      exactMatch: {
        status: "matched",
        queryKind: "title",
        workIds: ["ol-OL1W"],
      },
      results: [
        {
          book: baseResponse.results[0]!.book,
          similarity: null,
          matchTypes: ["exact"],
        },
      ],
    }

    const html = renderToStaticMarkup(
      <SearchResults response={exactResponse} clearFiltersHref="/search" />
    )

    expect(html).toContain("Exact match found")
    expect(html).toContain("Exact match")
    expect(html).not.toContain("Model similarity")
  })

  it("renders empty-filter state with a clear-filters link", () => {
    const emptyResponse: SearchResponse = {
      ...baseResponse,
      exactMatch: {
        status: "not_applicable",
        queryKind: null,
        workIds: [],
      },
      results: [],
      pagination: { page: 1, limit: 20, total: 0, hasMore: false },
      filters: { category: ["poetry"] },
    }

    const html = renderToStaticMarkup(
      <SearchResults
        response={emptyResponse}
        clearFiltersHref="/search?q=memory"
      />
    )

    expect(html).toContain("No books match these filters.")
    expect(html).toContain('href="/search?q=memory"')
    expect(html).toContain("Clear filters")
  })
})
