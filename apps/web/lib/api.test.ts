import { describe, expect, it } from "bun:test"

import { ApiError, getCategories, getPopularBooks } from "./api"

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
