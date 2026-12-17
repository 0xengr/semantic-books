import { describe, expect, it } from "bun:test"
import { renderToStaticMarkup } from "react-dom/server"

import type { BookSummary } from "@semantic-books/schemas"

import { BookCard } from "./book-card"
import { BookCover } from "./book-cover"
import { SimilarityIndicator, formatSimilarity } from "./similarity-indicator"
import { EmptyState, ErrorState, LoadingState } from "./states"

const baseBook: BookSummary = {
  id: "ol-OL1W",
  title: "The Unquiet Mind",
  authors: ["Ada Reader"],
  description: "A careful look at memory, attention, and the habits of thought.",
  categories: ["Psychology"],
  rating: 4.2,
  ratingsCount: 310,
  publishedYear: 2019,
}

describe("BookCover", () => {
  it("renders an accessible placeholder when no cover URL is provided", () => {
    const html = renderToStaticMarkup(<BookCover title="The Unquiet Mind" />)

    expect(html).toContain('role="img"')
    expect(html).toContain('aria-label="Cover not available for The Unquiet Mind"')
    expect(html).toContain("The Unquiet Mind")
    expect(html).not.toContain("<img")
  })

  it("renders a decorative image when a cover URL is provided", () => {
    const html = renderToStaticMarkup(
      <BookCover
        title="The Unquiet Mind"
        coverUrl="https://covers.openlibrary.org/b/id/1-M.jpg"
        decorative
      />
    )

    expect(html).toContain("<img")
    expect(html).toContain('alt=""')
    expect(html).toContain("https://covers.openlibrary.org/b/id/1-M.jpg")
    expect(html).not.toContain("Cover not available")
  })
})

describe("BookCard", () => {
  it("renders book metadata, rating, and similarity when present", () => {
    const html = renderToStaticMarkup(
      <BookCard book={baseBook} similarity={0.84} matchTypes={["exact"]} />
    )

    expect(html).toContain('href="/books/ol-OL1W"')
    expect(html).toContain("The Unquiet Mind")
    expect(html).toContain("Ada Reader")
    expect(html).toContain("A careful look at memory")
    expect(html).toContain("Psychology")
    expect(html).toContain("4.2 out of 5")
    expect(html).toContain("310 ratings")
    expect(html).toContain("Exact match")
    expect(html).toContain("Model similarity")
    expect(html).toContain("0.84")
    expect(html).not.toContain("%")
  })

  it("omits rating and similarity when they are unavailable", () => {
    const bookWithoutRating: BookSummary = {
      ...baseBook,
      rating: undefined,
      ratingsCount: undefined,
    }

    const html = renderToStaticMarkup(
      <BookCard book={bookWithoutRating} similarity={null} />
    )

    expect(html).not.toContain("out of 5")
    expect(html).not.toContain("ratings")
    expect(html).not.toContain("Model similarity")
    expect(html).not.toContain("<img")
    expect(html).toContain("The Unquiet Mind")
  })
})

describe("SimilarityIndicator", () => {
  it("formats similarity as a decimal and states it is not a probability or percentage", () => {
    const html = renderToStaticMarkup(<SimilarityIndicator value={0.84} />)

    expect(html).toContain("Model similarity")
    expect(html).toContain("0.84")
    expect(html).toContain("not a probability or a match percentage")
    expect(html).not.toContain("%")
  })

  it("formats values as two-decimal strings without negative zero", () => {
    expect(formatSimilarity(0.84)).toBe("0.84")
    expect(formatSimilarity(1)).toBe("1.00")
    expect(formatSimilarity(-0)).toBe("0.00")
  })
})

describe("page states", () => {
  it("renders loading state with status role, aria-busy, and hidden skeleton", () => {
    const html = renderToStaticMarkup(<LoadingState label="Finding books" />)

    expect(html).toContain('role="status"')
    expect(html).toContain('aria-busy="true"')
    expect(html).toContain("Finding books")
    expect(html).toContain('aria-hidden="true"')
  })

  it("renders empty state with status role and action", () => {
    const html = renderToStaticMarkup(
      <EmptyState
        title="No books match these filters"
        description="Try removing a filter or broadening your search."
        action={<button type="button">Clear filters</button>}
      />
    )

    expect(html).toContain('role="status"')
    expect(html).toContain("No books match these filters")
    expect(html).toContain("Clear filters")
  })

  it("renders error state as an alert with a retry action", () => {
    const html = renderToStaticMarkup(
      <ErrorState description="The catalog is unavailable." onRetry={() => {}} />
    )

    expect(html).toContain('role="alert"')
    expect(html).toContain("The catalog is unavailable.")
    expect(html).toContain('<button type="button"')
    expect(html).toContain("Try again")
  })
})
