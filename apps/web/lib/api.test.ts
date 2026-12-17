import { describe, expect, it } from "bun:test"

import {
  ApiError,
  buildClearFiltersHref,
  buildSearchApiQuery,
  buildSearchHrefWithUpdates,
  countActiveFilters,
  formatApiError,
  getBookDetail,
  getCategories,
  getPopularBooks,
  getSimilarBooks,
  hasSearchCriteria,
  searchBooks,
} from "./api"

describe("getCategories", () => {
  it("fetches categories from the configured API base URL and parses the response", async () => {
    let requestedUrl = ""
    const fakeFetch = async (input: string | URL | Request) => {
      requestedUrl = String(input)
      return new Response(
        JSON.stringify({
          categories: [
            { slug: "poetry", label: "Poetry", count: 104 },
            { slug: "science", label: "Science", count: 210 },
          ],
        }),
        { status: 200, headers: { "content-type": "application/json" } }
      )
    }

    const response = await getCategories({
      baseUrl: "http://api.test",
      fetchImpl: fakeFetch,
    })

    expect(requestedUrl).toBe("http://api.test/api/categories")
    expect(response.categories).toEqual([
      { slug: "poetry", label: "Poetry", count: 104 },
      { slug: "science", label: "Science", count: 210 },
    ])
  })

  it("throws an ApiError with the structured error envelope", async () => {
    const fakeFetch = async () =>
      new Response(
        JSON.stringify({
          error: {
            code: "internal_error",
            message: "Internal server error",
          },
        }),
        { status: 500, headers: { "content-type": "application/json" } }
      )

    const request = getCategories({
      baseUrl: "http://api.test",
      fetchImpl: fakeFetch,
    })

    expect(request).rejects.toBeInstanceOf(ApiError)
    await expect(request).rejects.toMatchObject({
      status: 500,
      code: "internal_error",
      message: "Internal server error",
    })
  })
})

describe("getPopularBooks", () => {
  it("requests the popular endpoint with a limit and parses basis and items", async () => {
    let requestedUrl = ""
    const fakeFetch = async (input: string | URL | Request) => {
      requestedUrl = String(input)
      return new Response(
        JSON.stringify({
          basis: "bayesian_rating",
          items: [
            {
              id: "ol-OL1W",
              title: "The Unquiet Mind",
              authors: ["Ada Reader"],
              description: "A careful look at memory and attention.",
              categories: ["Psychology"],
              rating: 4.2,
              ratingsCount: 310,
              publishedYear: 2019,
            },
          ],
        }),
        { status: 200, headers: { "content-type": "application/json" } }
      )
    }

    const response = await getPopularBooks({
      limit: 6,
      baseUrl: "http://api.test",
      fetchImpl: fakeFetch,
    })

    expect(requestedUrl).toBe("http://api.test/api/books/popular?limit=6")
    expect(response.basis).toBe("bayesian_rating")
    expect(response.items[0]?.title).toBe("The Unquiet Mind")
  })
})

describe("buildSearchApiQuery", () => {
  it("keeps search and filter parameters and joins category variants", () => {
    const query = buildSearchApiQuery({
      q: "  memory and attention  ",
      mode: "semantic",
      category: ["psychology", "science,technology"],
      author: "Ada Reader",
      yearFrom: "1990",
      page: "2",
      empty: "",
    })

    const params = new URLSearchParams(query)
    expect(params.get("q")).toBe("memory and attention")
    expect(params.get("mode")).toBe("semantic")
    expect(params.getAll("category")).toEqual([
      "psychology",
      "science",
      "technology",
    ])
    expect(params.get("author")).toBe("Ada Reader")
    expect(params.get("yearFrom")).toBe("1990")
    expect(params.get("page")).toBe("2")
    expect(params.has("empty")).toBe(false)
  })
})

describe("hasSearchCriteria", () => {
  it("is true for a query or any active filter and false for empty params", () => {
    expect(hasSearchCriteria({})).toBe(false)
    expect(hasSearchCriteria({ q: "  " })).toBe(false)
    expect(hasSearchCriteria({ q: "memory" })).toBe(true)
    expect(hasSearchCriteria({ category: "poetry" })).toBe(true)
    expect(hasSearchCriteria({ minRating: "4" })).toBe(true)
  })
})

describe("buildClearFiltersHref", () => {
  it("removes filters and page while preserving the query and mode", () => {
    const href = buildClearFiltersHref({
      q: "memory",
      mode: "semantic",
      category: "poetry",
      author: "Ada",
      yearFrom: "1990",
      minRating: "4",
      page: "3",
      limit: "10",
    })

    expect(href).toBe("/search?q=memory&mode=semantic")
    expect(buildClearFiltersHref({ category: "poetry" })).toBe("/search")
  })
})

describe("buildSearchHrefWithUpdates", () => {
  it("applies updates, supports arrays, and resets the page by default", () => {
    const href = buildSearchHrefWithUpdates(
      new URLSearchParams("q=memory&mode=semantic&page=3&category=poetry"),
      {
        category: ["science", "technology"],
        yearFrom: "1990",
        author: null,
      },
      { resetPage: true }
    )

    const params = new URLSearchParams(href.split("?")[1])
    expect(href.startsWith("/search?")).toBe(true)
    expect(params.get("q")).toBe("memory")
    expect(params.get("mode")).toBe("semantic")
    expect(params.getAll("category")).toEqual(["science", "technology"])
    expect(params.get("yearFrom")).toBe("1990")
    expect(params.has("author")).toBe(false)
    expect(params.has("page")).toBe(false)
  })

  it("preserves the page unless resetPage is requested", () => {
    const href = buildSearchHrefWithUpdates(
      new URLSearchParams("q=memory&mode=lexical&page=2&category=poetry"),
      { page: "3" }
    )

    const params = new URLSearchParams(href.split("?")[1])
    expect(params.get("page")).toBe("3")
    expect(params.get("q")).toBe("memory")
    expect(params.get("mode")).toBe("lexical")
    expect(params.get("category")).toBe("poetry")
  })
})

describe("countActiveFilters", () => {
  it("counts selected categories and each scalar filter", () => {
    expect(countActiveFilters({})).toBe(0)
    expect(
      countActiveFilters({
        category: ["poetry", "fiction"],
        author: "Ada",
        minRating: 4,
        maxRating: 5,
      })
    ).toBe(5)
    expect(countActiveFilters({ yearFrom: 1990, yearTo: 2000 })).toBe(2)
  })
})

const workResponse = {
  id: "ol-OL1W",
  title: "The Unquiet Mind",
  authors: ["Ada Reader"],
  description: "A careful look at memory and attention.",
  categories: ["Psychology"],
  subjects: ["Memory"],
  keywords: ["attention"],
  isbn10: [],
  isbn13: ["9780000000002"],
  language: "eng",
  editions: [],
  identifiers: { openLibraryWorkId: "OL1W" },
  provenance: [
    {
      source: "open_library",
      sourceId: "OL1W",
      fields: ["title", "authors"],
      attribution: "Open Library",
    },
  ],
  source: "open_library",
  sourceUrl: "https://openlibrary.org/works/OL1W",
  attribution: "Open Library",
  createdAt: "2026-12-17T00:00:00.000Z",
  updatedAt: "2026-12-17T00:00:00.000Z",
}

describe("getBookDetail", () => {
  it("fetches and parses a work by encoded id", async () => {
    let requestedUrl = ""
    const fakeFetch = async (input: string | URL | Request) => {
      requestedUrl = String(input)
      return new Response(JSON.stringify(workResponse), {
        status: 200,
        headers: { "content-type": "application/json" },
      })
    }

    const work = await getBookDetail("ol-OL1W", {
      baseUrl: "http://api.test",
      fetchImpl: fakeFetch,
    })

    expect(requestedUrl).toBe("http://api.test/api/books/ol-OL1W")
    expect(work.title).toBe("The Unquiet Mind")
    expect(work.provenance[0]?.source).toBe("open_library")
  })

  it("maps a 404 response to an ApiError with status 404", async () => {
    const fakeFetch = async () =>
      new Response(
        JSON.stringify({
          error: { code: "not_found", message: "Book not found" },
        }),
        { status: 404, headers: { "content-type": "application/json" } }
      )

    let caught: unknown
    try {
      await getBookDetail("missing", {
        baseUrl: "http://api.test",
        fetchImpl: fakeFetch,
      })
    } catch (error) {
      caught = error
    }

    expect(caught).toBeInstanceOf(ApiError)
    expect(caught).toMatchObject({ status: 404, code: "not_found" })
  })
})

describe("getSimilarBooks", () => {
  it("requests the similar endpoint with query params and parses scored items", async () => {
    let requestedUrl = ""
    const fakeFetch = async (input: string | URL | Request) => {
      requestedUrl = String(input)
      return new Response(
        JSON.stringify({
          workId: "ol-OL1W",
          results: [
            {
              book: {
                id: "ol-OL2W",
                title: "A Neighbor",
                authors: ["Grace Writer"],
                description: "Another book.",
                categories: ["Psychology"],
              },
              similarity: 0.84,
              matchTypes: ["semantic"],
            },
          ],
          pagination: { page: 1, limit: 6, total: 1, hasMore: false },
          filters: {},
        }),
        { status: 200, headers: { "content-type": "application/json" } }
      )
    }

    const response = await getSimilarBooks("ol-OL1W", "limit=6", {
      baseUrl: "http://api.test",
      fetchImpl: fakeFetch,
    })

    expect(requestedUrl).toBe(
      "http://api.test/api/books/ol-OL1W/similar?limit=6"
    )
    expect(response.results[0]?.book.title).toBe("A Neighbor")
    expect(response.results[0]?.similarity).toBe(0.84)
  })
})

describe("searchBooks", () => {
  it("requests the search endpoint with query params and parses the response", async () => {
    let requestedUrl = ""
    const fakeFetch = async (input: string | URL | Request) => {
      requestedUrl = String(input)
      return new Response(
        JSON.stringify({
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
              },
              similarity: 0.84,
              matchTypes: ["semantic", "lexical"],
            },
          ],
          pagination: { page: 1, limit: 20, total: 1, hasMore: false },
          filters: {},
        }),
        { status: 200, headers: { "content-type": "application/json" } }
      )
    }

    const response = await searchBooks("q=memory&mode=auto", {
      baseUrl: "http://api.test",
      fetchImpl: fakeFetch,
    })

    expect(requestedUrl).toBe("http://api.test/api/books/search?q=memory&mode=auto")
    expect(response.results[0]?.book.title).toBe("The Unquiet Mind")
    expect(response.results[0]?.similarity).toBe(0.84)
  })

  it("maps a 400 validation envelope to an ApiError and formats its issues", async () => {
    const fakeFetch = async () =>
      new Response(
        JSON.stringify({
          error: {
            code: "invalid_request",
            message: "Invalid request parameters",
            details: {
              issues: [
                {
                  path: ["yearFrom"],
                  code: "too_small",
                  message: "Too small",
                },
              ],
            },
          },
        }),
        { status: 400, headers: { "content-type": "application/json" } }
      )

    let caught: unknown
    try {
      await searchBooks("yearFrom=12", {
        baseUrl: "http://api.test",
        fetchImpl: fakeFetch,
      })
    } catch (error) {
      caught = error
    }

    expect(caught).toBeInstanceOf(ApiError)
    expect(caught).toMatchObject({
      status: 400,
      code: "invalid_request",
    })
    expect(formatApiError(caught as ApiError)).toContain("yearFrom")
    expect(formatApiError(caught as ApiError)).toContain("Too small")
  })
})
