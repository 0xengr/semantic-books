import { describe, expect, it } from "bun:test"
import { renderToStaticMarkup } from "react-dom/server"

import type { Edition, SimilarBookItem } from "@semantic-books/schemas"

import { EditionsList, sourceDisplayName } from "./editions-list"
import { SimilarBooks } from "./similar-books"

const edition: Edition = {
  editionId: "OL1M",
  title: "The Unquiet Mind",
  isbn10: ["0306406152"],
  isbn13: ["9780306406157"],
  publisher: "Quiet Press",
  publishedDate: "2019",
  source: "open_library",
  sourceUrl: "https://openlibrary.org/books/OL1M",
}

const similarItem: SimilarBookItem = {
  book: {
    id: "ol-OL2W",
    title: "A Neighbor",
    authors: ["Grace Writer"],
    description: "Another book about memory.",
    categories: ["Psychology"],
  },
  similarity: 0.84,
  matchTypes: ["semantic"],
}

describe("EditionsList", () => {
  it("renders edition metadata, ISBNs, source link, and cover fallback", () => {
    const html = renderToStaticMarkup(
      <EditionsList editions={[edition]} workTitle="The Unquiet Mind" />
    )

    expect(html).toContain("Editions")
    expect(html).toContain("Quiet Press")
    expect(html).toContain("2019")
    expect(html).toContain("ISBN-13: 9780306406157")
    expect(html).toContain("ISBN-10: 0306406152")
    expect(html).toContain("Open Library")
    expect(html).toContain('href="https://openlibrary.org/books/OL1M"')
    expect(html).toContain('aria-hidden="true"')
  })

  it("renders nothing when there are no editions", () => {
    expect(renderToStaticMarkup(<EditionsList editions={[]} />)).toBe("")
  })

  it("maps source identifiers to display labels", () => {
    expect(sourceDisplayName("open_library")).toBe("Open Library")
    expect(sourceDisplayName("google_books")).toBe("Google Books")
  })
})

describe("SimilarBooks", () => {
  it("renders explanatory copy and scored similar book links", () => {
    const html = renderToStaticMarkup(
      <SimilarBooks items={[similarItem]} />
    )

    expect(html).toContain("Similar books")
    expect(html).toContain("Model similarity")
    expect(html).toContain("not a probability or a match percentage")
    expect(html).toContain("0.84")
    expect(html).toContain('href="/books/ol-OL2W"')
    expect(html).toContain("A Neighbor")
    expect(html).toContain("Grace Writer")
    expect(html).toContain("Cover not available for A Neighbor")
    expect(html).not.toContain("%")
  })

  it("renders an empty message instead of fabricated neighbors", () => {
    const html = renderToStaticMarkup(<SimilarBooks items={[]} />)

    expect(html).toContain("No similar books are available right now.")
  })

  it("renders a scoped alert when similar books fail to load", () => {
    const html = renderToStaticMarkup(
      <SimilarBooks items={[]} unavailable />
    )

    expect(html).toContain('role="alert"')
    expect(html).toContain("Similar books could not be loaded right now.")
  })
})
