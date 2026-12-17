import { describe, expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Work } from "@semantic-books/schemas";
import { normalizeTitle } from "./query-normalize";
import { BookRepository } from "./repository";
import { createBookRow, type BookRow } from "./schema";
import {
  getSimilarBooks,
  type SimilarBooksRepository,
} from "./similar";

function makeRow(
  id: string,
  overrides: Partial<Work>,
  embedding: number[]
): BookRow {
  const title = overrides.title ?? `Title ${id}`;
  const work: Work = {
    id,
    title,
    authors: ["Default Author"],
    description: `Description for ${title}.`,
    categories: ["technology"],
    subjects: [],
    keywords: [],
    language: "en",
    isbn10: [],
    isbn13: [],
    editions: [],
    identifiers: {},
    provenance: [],
    source: "open_library",
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-02T00:00:00.000Z",
    ...overrides,
    ...(overrides.title !== undefined ? { title } : {}),
  };

  return createBookRow({
    work,
    normalizedTitle: normalizeTitle(title),
    embedding,
    embeddingMetadata: {
      embeddingModel: "fake-embedding-8b",
      embeddingDimension: 2,
      embeddingInputVersion: "doc-v1",
      embeddingQueryVersion: "query-v1",
      embeddingInputHash: `hash-${id}`,
      embeddedAt: "2026-01-03T00:00:00.000Z",
    },
  });
}

function makeSimilarityRows(): BookRow[] {
  return [
    makeRow(
      "source",
      {
        title: "Source Work",
        authors: ["Source Author"],
        categories: ["technology"],
        rating: 4.5,
        ratingsCount: 50,
        publishedYear: 2020,
      },
      [1, 0]
    ),
    makeRow(
      "identical",
      {
        title: "Identical Vector",
        authors: ["Neighbor Author"],
        categories: ["technology"],
        rating: 4.0,
        ratingsCount: 20,
        publishedYear: 2019,
      },
      [1, 0]
    ),
    makeRow(
      "near",
      {
        title: "Near Neighbor",
        authors: ["Neighbor Author"],
        categories: ["technology"],
        rating: 4.8,
        ratingsCount: 100,
        publishedYear: 2021,
      },
      [0.8, 0.6]
    ),
    makeRow(
      "history",
      {
        title: "History Neighbor",
        authors: ["History Author"],
        categories: ["history"],
        rating: 3.5,
        ratingsCount: 10,
        publishedYear: 2010,
      },
      [0.6, 0.8]
    ),
    makeRow(
      "orthogonal",
      {
        title: "Orthogonal Neighbor",
        categories: ["mystery"],
        publishedYear: 2005,
      },
      [0, 1]
    ),
    makeRow(
      "opposite",
      {
        title: "Opposite Neighbor",
        categories: ["mystery"],
        publishedYear: 2000,
      },
      [-1, 0]
    ),
  ];
}

async function withSimilarityRepository(
  run: (repository: BookRepository) => Promise<void>
): Promise<void> {
  const dir = await mkdtemp(join(tmpdir(), "semantic-books-similar-"));
  const repository = await BookRepository.open({
    dbPath: dir,
    dimensions: 2,
  });
  try {
    await repository.upsert(makeSimilarityRows());
    await run(repository);
  } finally {
    repository.close();
    await rm(dir, { recursive: true, force: true });
  }
}

describe("getSimilarBooks", () => {
  test("returns semantic neighbors with similarity and excludes the source work", async () => {
    await withSimilarityRepository(async (repository) => {
      const response = await getSimilarBooks(
        { workId: "source" },
        { repository }
      );

      expect(response).not.toBeNull();
      expect(response!.workId).toBe("source");
      expect(response!.filters).toEqual({});
      expect(response!.results).toHaveLength(5);
      expect(response!.results.map((item) => item.book.id)).not.toContain(
        "source"
      );
      expect(response!.results[0]!.book.id).toBe("identical");
      expect(response!.results[0]!.similarity).toBeCloseTo(1, 4);
      expect(
        response!.results.every(
          (item) =>
            item.similarity !== null &&
            item.similarity >= -1 &&
            item.similarity <= 1 &&
            item.matchTypes.length === 1 &&
            item.matchTypes[0] === "semantic"
        )
      ).toBe(true);
      expect(response!.pagination).toEqual({
        page: 1,
        limit: 20,
        total: 5,
        hasMore: false,
      });
    });
  });

  test("applies filters to similar results", async () => {
    await withSimilarityRepository(async (repository) => {
      const byCategory = await getSimilarBooks(
        { workId: "source", category: ["history"] },
        { repository }
      );
      expect(byCategory!.filters).toEqual({ category: ["history"] });
      expect(byCategory!.results.map((item) => item.book.id)).toEqual([
        "history",
      ]);
      expect(byCategory!.results[0]!.similarity).toBeCloseTo(0.6, 4);

      const technology = await getSimilarBooks(
        {
          workId: "source",
          category: ["technology"],
          minRating: 4.5,
        },
        { repository }
      );
      expect(technology!.results.map((item) => item.book.id)).toEqual(["near"]);
      expect(technology!.filters).toEqual({
        category: ["technology"],
        minRating: 4.5,
      });
    });
  });

  test("paginates the top-50 similarity window", async () => {
    await withSimilarityRepository(async (repository) => {
      const pageOne = await getSimilarBooks(
        { workId: "source", page: 1, limit: 2 },
        { repository }
      );
      expect(pageOne!.results).toHaveLength(2);
      expect(pageOne!.pagination).toEqual({
        page: 1,
        limit: 2,
        total: 5,
        hasMore: true,
      });

      const pageThree = await getSimilarBooks(
        { workId: "source", page: 3, limit: 2 },
        { repository }
      );
      expect(pageThree!.results).toHaveLength(1);
      expect(pageThree!.pagination).toEqual({
        page: 3,
        limit: 2,
        total: 5,
        hasMore: false,
      });
      expect(pageThree!.results[0]!.similarity).not.toBeNull();
    });
  });

  test("returns null for an unknown source work", async () => {
    await withSimilarityRepository(async (repository) => {
      expect(
        await getSimilarBooks({ workId: "missing" }, { repository })
      ).toBeNull();
    });
  });

  test("excludes the source before applying the 50-result cap", async () => {
    const sourceRow = makeRow("source", { title: "Source" }, [1, 0]);
    const neighborRows = Array.from({ length: 55 }, (_, index) =>
      makeRow(
        `neighbor-${String(index).padStart(2, "0")}`,
        { title: `Neighbor ${index}` },
        [1, 0]
      )
    );
    const allRows = [sourceRow, ...neighborRows];
    const repository: SimilarBooksRepository = {
      async getById(id) {
        return id === "source" ? sourceRow : null;
      },
      async vectorSearch(_vector, options = {}) {
        const limit = options.limit ?? allRows.length;
        return allRows.slice(0, limit).map((row, index) => ({
          row,
          similarity: 1 - index / 100,
        }));
      },
    };

    const response = await getSimilarBooks(
      { workId: "source", limit: 50 },
      { repository }
    );

    expect(response!.results).toHaveLength(50);
    expect(response!.pagination).toEqual({
      page: 1,
      limit: 50,
      total: 50,
      hasMore: false,
    });
    expect(response!.results.map((item) => item.book.id)).not.toContain(
      "source"
    );
    expect(response!.results[0]!.book.id).toBe("neighbor-00");
  });

  test("returns only one result for duplicate work records with the same title and first author", async () => {
    const sourceRow = makeRow("source", { title: "Source Work" }, [1, 0]);
    const duplicateOne = makeRow(
      "duplicate-1",
      { title: "Same Work", authors: ["Ada Writer"] },
      [0.95, 0.05]
    );
    const duplicateTwo = makeRow(
      "duplicate-2",
      { title: "Same Work", authors: ["Ada Writer"], rating: 5 },
      [0.94, 0.06]
    );
    const otherRow = makeRow(
      "other",
      { title: "Other Work", authors: ["Grace Writer"] },
      [0.8, 0.6]
    );
    const rows = [sourceRow, duplicateOne, duplicateTwo, otherRow];
    const repository: SimilarBooksRepository = {
      async getById(id) {
        return rows.find((row) => row.id === id) ?? null;
      },
      async vectorSearch() {
        return rows.slice(1).map((row, index) => ({
          row,
          similarity: 1 - index / 10,
        }));
      },
    };

    const response = await getSimilarBooks(
      { workId: "source" },
      { repository }
    );

    expect(response!.results.map((item) => item.book.id)).toEqual([
      "duplicate-1",
      "other",
    ]);
  });
});

