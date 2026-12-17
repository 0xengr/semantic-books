import { describe, expect, test } from "bun:test";
import {
  CategoriesResponseSchema,
  ErrorEnvelopeSchema,
  PopularBooksResponseSchema,
  SearchRequestSchema,
  SearchResponseSchema,
  SimilarBooksResponseSchema,
  WorkSchema,
  type BookDetailResponse,
  type CategoriesResponse,
  type Edition,
  type ErrorEnvelope,
  type PopularBooksResponse,
  type Provenance,
  type SearchRequest,
  type SearchResponse,
  type SimilarBooksResponse,
  type Work,
} from "./index";

const NOW = "2026-12-17T00:00:00.000Z";
const CURRENT_YEAR = new Date().getFullYear();

const validEdition: Edition = {
  editionId: "OL123M",
  title: "Example Book",
  isbn10: ["1234567890"],
  isbn13: ["9781234567890"],
  publisher: "Example Press",
  publishedDate: "2019-01-01",
  coverUrl: "https://example.com/cover.jpg",
  source: "open_library",
  sourceUrl: "https://openlibrary.org/books/OL123M",
};

const validProvenance: Provenance = {
  source: "open_library",
  sourceId: "OL123W",
  sourceUrl: "https://openlibrary.org/works/OL123W",
  fields: ["title", "authors", "categories", "description"],
  license: "Public Domain",
  attribution: "Open Library",
};

const validWork: Work = {
  id: "ol-OL123W",
  title: "Example Book",
  subtitle: "A subtitle",
  authors: ["Example Author"],
  description: "Short description...",
  categories: ["Fiction", "Mystery"],
  subjects: ["Detective stories"],
  keywords: ["mystery"],
  publisher: "Example Press",
  publishedDate: "2019-01-01",
  publishedYear: 2019,
  isbn10: ["1234567890"],
  isbn13: ["9781234567890"],
  language: "en",
  coverUrl: "https://example.com/cover.jpg",
  rating: 4.2,
  ratingsCount: 310,
  editions: [validEdition],
  identifiers: { openLibraryWorkId: "OL123W" },
  provenance: [validProvenance],
  source: "open_library",
  sourceUrl: "https://openlibrary.org/works/OL123W",
  license: "Public Domain",
  attribution: "Open Library",
  createdAt: NOW,
  updatedAt: NOW,
};

const bookSummary = {
  id: "ol-OL123W",
  title: "Example Book",
  authors: ["Example Author"],
  description: "Short description...",
  categories: ["Fiction"],
  coverUrl: "https://example.com/cover.jpg",
  rating: 4.2,
  ratingsCount: 310,
  publishedYear: 2019,
};

describe("work schemas", () => {
  test("parses a valid Work with editions and provenance", () => {
    const parsed: Work = WorkSchema.parse(validWork);

    expect(parsed.id).toBe("ol-OL123W");
    expect(parsed.editions).toHaveLength(1);
    expect(parsed.editions[0]?.source).toBe("open_library");
    expect(parsed.provenance[0]?.fields).toContain("title");
  });

  test("rejects works with missing required fields or invalid bounds", () => {
    expect(() => WorkSchema.parse({ ...validWork, title: "   " })).toThrow();
    expect(() => WorkSchema.parse({ ...validWork, authors: [] })).toThrow();
    expect(() =>
      WorkSchema.parse({
        ...validWork,
        categories: ["A", "B", "C", "D"],
      }),
    ).toThrow();
    expect(() => WorkSchema.parse({ ...validWork, rating: 6 })).toThrow();
    expect(() => WorkSchema.parse({ ...validWork, ratingsCount: -1 })).toThrow();
  });
});

describe("SearchRequestSchema", () => {
  test("defaults mode, page, and limit and trims q", () => {
    const parsed: SearchRequest = SearchRequestSchema.parse({
      q: "  human psychology  ",
    });

    expect(parsed.q).toBe("human psychology");
    expect(parsed.mode).toBe("auto");
    expect(parsed.page).toBe(1);
    expect(parsed.limit).toBe(20);
  });

  test("allows omitted q when at least one filter is present", () => {
    const parsed: SearchRequest = SearchRequestSchema.parse({
      category: ["fiction", "mystery"],
      yearFrom: "1900",
      yearTo: "2020",
      minRating: "3.5",
      maxRating: "5",
      page: "2",
      limit: "50",
    });

    expect(parsed.q).toBeUndefined();
    expect(parsed.category).toEqual(["fiction", "mystery"]);
    expect(parsed.yearFrom).toBe(1900);
    expect(parsed.yearTo).toBe(2020);
    expect(parsed.minRating).toBe(3.5);
    expect(parsed.maxRating).toBe(5);
    expect(parsed.page).toBe(2);
    expect(parsed.limit).toBe(50);
  });

  test("allows an author filter without q", () => {
    const parsed = SearchRequestSchema.parse({ author: "Ursula K. Le Guin" });
    expect(parsed.author).toBe("Ursula K. Le Guin");
    expect(parsed.mode).toBe("auto");
  });

  test("rejects missing q when no filter is active", () => {
    expect(() => SearchRequestSchema.parse({})).toThrow();
    expect(() => SearchRequestSchema.parse({ category: [] })).toThrow();
    expect(() => SearchRequestSchema.parse({ q: "" })).toThrow();
    expect(() => SearchRequestSchema.parse({ q: "   " })).toThrow();
  });

  test("rejects invalid mode, bounds, and inverted ranges", () => {
    expect(() =>
      SearchRequestSchema.parse({ q: "books", mode: "hybrid" }),
    ).toThrow();
    expect(() => SearchRequestSchema.parse({ q: "a".repeat(301) })).toThrow();
    expect(() =>
      SearchRequestSchema.parse({ q: "books", page: 0 }),
    ).toThrow();
    expect(() =>
      SearchRequestSchema.parse({ q: "books", limit: 0 }),
    ).toThrow();
    expect(() =>
      SearchRequestSchema.parse({ q: "books", limit: 51 }),
    ).toThrow();
    expect(() =>
      SearchRequestSchema.parse({ q: "books", yearFrom: 999 }),
    ).toThrow();
    expect(() =>
      SearchRequestSchema.parse({ q: "books", yearTo: CURRENT_YEAR + 1 }),
    ).toThrow();
    expect(() =>
      SearchRequestSchema.parse({ q: "books", minRating: -0.1 }),
    ).toThrow();
    expect(() =>
      SearchRequestSchema.parse({ q: "books", maxRating: 5.1 }),
    ).toThrow();
    expect(() =>
      SearchRequestSchema.parse({ q: "books", yearFrom: 2020, yearTo: 2019 }),
    ).toThrow();
    expect(() =>
      SearchRequestSchema.parse({ q: "books", minRating: 4, maxRating: 3 }),
    ).toThrow();
  });
});

describe("response schemas", () => {
  test("parses a valid SearchResponse with exact and hybrid results", () => {
    const response = {
      query: "human psychology",
      mode: "auto",
      retrievalMode: "hybrid",
      exactMatch: {
        status: "not_in_catalog",
        queryKind: "title",
        workIds: [],
      },
      results: [
        {
          book: bookSummary,
          similarity: null,
          matchTypes: ["exact"],
        },
        {
          book: { ...bookSummary, id: "ol-OL456W" },
          similarity: 0.84,
          matchTypes: ["semantic", "lexical"],
        },
      ],
      pagination: { page: 1, limit: 20, total: 47, hasMore: true },
      filters: {},
    };

    const parsed: SearchResponse = SearchResponseSchema.parse(response);
    expect(parsed.retrievalMode).toBe("hybrid");
    expect(parsed.results[0]?.similarity).toBeNull();
    expect(parsed.results[1]?.similarity).toBe(0.84);
    expect(parsed.exactMatch.status).toBe("not_in_catalog");
  });

  test("rejects invalid SearchResponse shapes", () => {
    const base = {
      query: "human psychology",
      mode: "auto",
      retrievalMode: "hybrid",
      exactMatch: { status: "matched", queryKind: "title", workIds: ["ol-1"] },
      results: [
        { book: bookSummary, similarity: 0.5, matchTypes: ["semantic"] },
      ],
      pagination: { page: 1, limit: 20, total: 1, hasMore: false },
      filters: {},
    };

    expect(() =>
      SearchResponseSchema.parse({ ...base, retrievalMode: "auto" }),
    ).toThrow();
    expect(() =>
      SearchResponseSchema.parse({ ...base, exactMatch: { status: "weird", queryKind: null, workIds: [] } }),
    ).toThrow();
    expect(() =>
      SearchResponseSchema.parse({
        ...base,
        results: [
          { book: bookSummary, similarity: 1.2, matchTypes: ["semantic"] },
        ],
      }),
    ).toThrow();
    expect(() =>
      SearchResponseSchema.parse({ ...base, pagination: { page: 1 } }),
    ).toThrow();
  });

  test("parses detail, similar, popular, and category responses", () => {
    const detail: BookDetailResponse = WorkSchema.parse(validWork);
    expect(detail.id).toBe("ol-OL123W");

    const similar = {
      workId: "ol-OL123W",
      results: [
        {
          book: { ...bookSummary, id: "ol-OL999W" },
          similarity: 0.91,
          matchTypes: ["semantic"],
        },
      ],
      pagination: { page: 1, limit: 20, total: 1, hasMore: false },
      filters: { category: ["fiction"] },
    };
    const parsedSimilar: SimilarBooksResponse =
      SimilarBooksResponseSchema.parse(similar);
    expect(parsedSimilar.results[0]?.similarity).toBe(0.91);
    expect(() =>
      SimilarBooksResponseSchema.parse({
        ...similar,
        results: [{ ...similar.results[0], similarity: null }],
      }),
    ).toThrow();

    const popular = {
      basis: "bayesian_rating",
      items: [bookSummary],
    };
    const parsedPopular: PopularBooksResponse =
      PopularBooksResponseSchema.parse(popular);
    expect(parsedPopular.basis).toBe("bayesian_rating");
    expect(() =>
      PopularBooksResponseSchema.parse({ ...popular, basis: "trending" }),
    ).toThrow();

    const categories = {
      categories: [{ slug: "fiction", label: "Fiction", count: 120 }],
    };
    const parsedCategories: CategoriesResponse =
      CategoriesResponseSchema.parse(categories);
    expect(parsedCategories.categories[0]?.count).toBe(120);
  });

  test("parses valid ErrorEnvelope and rejects empty codes", () => {
    const parsed: ErrorEnvelope = ErrorEnvelopeSchema.parse({
      error: {
        code: "NOT_FOUND",
        message: "Book not found",
        details: { id: "unknown" },
      },
    });
    expect(parsed.error.code).toBe("NOT_FOUND");

    expect(
      ErrorEnvelopeSchema.parse({
        error: { code: "BAD_REQUEST", message: "Invalid request" },
      }).error.details,
    ).toBeUndefined();

    expect(() =>
      ErrorEnvelopeSchema.parse({ error: { code: "", message: "x" } }),
    ).toThrow();
    expect(() =>
      ErrorEnvelopeSchema.parse({ error: { code: "X", message: "" } }),
    ).toThrow();
  });
});
