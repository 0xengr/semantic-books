import { describe, expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Work } from "@semantic-books/schemas";
import { findExactMatch } from "./exact";
import { normalizeExactQuery } from "./query-normalize";
import { BookRepository } from "./repository";
import { createBookRow, type BookRow } from "./schema";

function makeWork(overrides: Partial<Work> = {}): Work {
  return {
    id: "work-1",
    title: "Reliable Software",
    authors: ["Ada Lovelace"],
    description: "A practical guide to reliable software engineering.",
    categories: ["technology"],
    subjects: ["Software Engineering"],
    keywords: ["craftsmanship"],
    publisher: "Example Press",
    publishedDate: "2020-01-01",
    publishedYear: 2020,
    isbn10: ["0306406152"],
    isbn13: ["9780306406157"],
    language: "en",
    rating: 4.2,
    ratingsCount: 42,
    editions: [],
    identifiers: { openLibraryWorkId: "OL1W" },
    provenance: [
      {
        source: "open_library",
        sourceId: "OL1W",
        fields: ["title", "authors"],
      },
    ],
    source: "open_library",
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-02T00:00:00.000Z",
    ...overrides,
  };
}

function makeRow(work: Work): BookRow {
  return createBookRow({
    work,
    normalizedTitle: work.title
      .normalize("NFKD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLowerCase()
      .replace(/[^\p{L}\p{N}]+/gu, " ")
      .trim(),
    embedding: [1, 0],
    embeddingMetadata: {
      embeddingModel: "fake-embedding-8b",
      embeddingDimension: 2,
      embeddingInputVersion: "doc-v1",
      embeddingQueryVersion: "query-v1",
      embeddingInputHash: `hash-${work.id}`,
      embeddedAt: "2026-01-03T00:00:00.000Z",
    },
  });
}

async function withRepository(
  run: (repository: BookRepository) => Promise<void>
): Promise<void> {
  const dir = await mkdtemp(join(tmpdir(), "semantic-books-exact-"));
  const repository = await BookRepository.open({ dbPath: dir, dimensions: 2 });
  try {
    await repository.upsert([
      makeRow(makeWork()),
      makeRow(
        makeWork({
          id: "work-2",
          title: "Garden Guide",
          authors: ["Alan Turing"],
          description: "Growing tomatoes in soil.",
          categories: ["self-improvement"],
          subjects: ["Gardening"],
          publisher: "Other Press",
          publishedDate: "2015-05-01",
          publishedYear: 2015,
          isbn10: [],
          isbn13: ["9780140449136"],
          rating: 4.8,
          ratingsCount: 12,
          identifiers: { openLibraryWorkId: "OL2W" },
          provenance: [
            {
              source: "open_library",
              sourceId: "OL2W",
              fields: ["title", "authors"],
            },
          ],
        })
      ),
    ]);
    await run(repository);
  } finally {
    repository.close();
    await rm(dir, { recursive: true, force: true });
  }
}

describe("query normalization", () => {
  test("normalizes titles for equality across case, punctuation, whitespace, and diacritics", () => {
    expect(normalizeExactQuery("  The   Hobbit! ")).toEqual({
      kind: "title",
      normalizedTitle: "the hobbit",
    });
    expect(normalizeExactQuery("Café au Lait")).toEqual({
      kind: "title",
      normalizedTitle: "cafe au lait",
    });
  });

  test("normalizes valid ISBN-10 and ISBN-13 with separators into equivalent candidates", () => {
    expect(normalizeExactQuery("0-306-40615-2")).toEqual({
      kind: "isbn",
      isbn10: "0306406152",
      isbn13: "9780306406157",
      candidates: ["0306406152", "9780306406157"],
    });
    expect(normalizeExactQuery("978 0 306 40615 7")).toEqual({
      kind: "isbn",
      isbn10: "0306406152",
      isbn13: "9780306406157",
      candidates: ["9780306406157", "0306406152"],
    });
  });

  test("treats invalid ISBN-like input as a title query", () => {
    expect(normalizeExactQuery("9780306406158")).toEqual({
      kind: "title",
      normalizedTitle: "9780306406158",
    });
    expect(normalizeExactQuery("12345")).toEqual({
      kind: "title",
      normalizedTitle: "12345",
    });
  });

  test("returns null for blank queries", () => {
    expect(normalizeExactQuery("   ")).toBeNull();
    expect(normalizeExactQuery("")).toBeNull();
  });
});

describe("findExactMatch", () => {
  test("matches titles case-insensitively with punctuation and whitespace differences", async () => {
    await withRepository(async (repository) => {
      const result = await findExactMatch({
        repository,
        query: "  RELIABLE   software! ",
      });

      expect(result.exactMatch).toEqual({
        status: "matched",
        queryKind: "title",
        workIds: ["work-1"],
      });
      expect(result.rows.map((row) => row.id)).toEqual(["work-1"]);
      expect(result.excludedRows).toEqual([]);
    });
  });

  test("matches ISBN-10 and ISBN-13 equivalents with separators", async () => {
    await withRepository(async (repository) => {
      const byIsbn13 = await findExactMatch({
        repository,
        query: "978-0-306-40615-7",
      });
      expect(byIsbn13.exactMatch).toEqual({
        status: "matched",
        queryKind: "isbn",
        workIds: ["work-1"],
      });

      const byIsbn10 = await findExactMatch({
        repository,
        query: "0-306-40615-2",
      });
      expect(byIsbn10.exactMatch).toEqual({
        status: "matched",
        queryKind: "isbn",
        workIds: ["work-1"],
      });

      // work-2 stores only the ISBN-13; querying its ISBN-10 still matches.
      const converted = await findExactMatch({
        repository,
        query: "0140449132",
      });
      expect(converted.exactMatch).toEqual({
        status: "matched",
        queryKind: "isbn",
        workIds: ["work-2"],
      });
    });
  });

  test("reports not_in_catalog for absent titles and valid ISBNs", async () => {
    await withRepository(async (repository) => {
      const missingTitle = await findExactMatch({
        repository,
        query: "Nonexistent Book",
      });
      expect(missingTitle.exactMatch).toEqual({
        status: "not_in_catalog",
        queryKind: "title",
        workIds: [],
      });
      expect(missingTitle.rows).toEqual([]);

      const missingIsbn = await findExactMatch({
        repository,
        query: "9780000000002",
      });
      expect(missingIsbn.exactMatch).toEqual({
        status: "not_in_catalog",
        queryKind: "isbn",
        workIds: [],
      });

      const invalidIsbn = await findExactMatch({
        repository,
        query: "9780306406158",
      });
      expect(invalidIsbn.exactMatch).toEqual({
        status: "not_in_catalog",
        queryKind: "title",
        workIds: [],
      });
    });
  });

  test("returns excluded_by_filters when an existing exact work fails active filters", async () => {
    await withRepository(async (repository) => {
      const byTitle = await findExactMatch({
        repository,
        query: "Reliable Software",
        filters: { category: ["history"] },
      });
      expect(byTitle.exactMatch).toEqual({
        status: "excluded_by_filters",
        queryKind: "title",
        workIds: [],
      });
      expect(byTitle.rows).toEqual([]);
      expect(byTitle.excludedRows.map((row) => row.id)).toEqual(["work-1"]);

      const byIsbn = await findExactMatch({
        repository,
        query: "9780306406157",
        filters: { minRating: 4.5 },
      });
      expect(byIsbn.exactMatch).toEqual({
        status: "excluded_by_filters",
        queryKind: "isbn",
        workIds: [],
      });
    });
  });

  test("applies matching filters including OR categories and AND across filter types", async () => {
    await withRepository(async (repository) => {
      const result = await findExactMatch({
        repository,
        query: "Reliable Software",
        filters: {
          category: ["history", "technology"],
          author: "lovelace",
          yearFrom: 2019,
          yearTo: 2021,
          minRating: 4,
          maxRating: 4.5,
        },
      });
      expect(result.exactMatch.status).toBe("matched");
      expect(result.rows.map((row) => row.id)).toEqual(["work-1"]);
    });
  });

  test("does not treat authors or publishers as exact-tier queries", async () => {
    await withRepository(async (repository) => {
      const byAuthor = await findExactMatch({
        repository,
        query: "Ada Lovelace",
      });
      expect(byAuthor.exactMatch).toEqual({
        status: "not_in_catalog",
        queryKind: "title",
        workIds: [],
      });

      const byPublisher = await findExactMatch({
        repository,
        query: "Example Press",
      });
      expect(byPublisher.exactMatch).toEqual({
        status: "not_in_catalog",
        queryKind: "title",
        workIds: [],
      });
    });
  });

  test("reports not_applicable when no query is present", async () => {
    await withRepository(async (repository) => {
      const result = await findExactMatch({ repository, query: "   " });
      expect(result.exactMatch).toEqual({
        status: "not_applicable",
        queryKind: null,
        workIds: [],
      });
      expect(result.rows).toEqual([]);
    });
  });
});
