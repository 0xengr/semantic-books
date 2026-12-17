import { describe, expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Work } from "@semantic-books/schemas";
import {
  computeBayesianScore,
  getPopularBooks,
} from "./popular";
import { normalizeTitle } from "./query-normalize";
import { BookRepository } from "./repository";
import { createBookRow, type BookRow } from "./schema";

function makeRow(id: string, overrides: Partial<Work> = {}): BookRow {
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
    embedding: [1, 0],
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

async function withPopularRepository(
  rows: BookRow[],
  run: (repository: BookRepository) => Promise<void>
): Promise<void> {
  const dir = await mkdtemp(join(tmpdir(), "semantic-books-popular-"));
  const repository = await BookRepository.open({
    dbPath: dir,
    dimensions: 2,
  });
  try {
    await repository.upsert(rows);
    await run(repository);
  } finally {
    repository.close();
    await rm(dir, { recursive: true, force: true });
  }
}

describe("computeBayesianScore", () => {
  test("applies the approved Bayesian weighted rating formula", () => {
    const score = computeBayesianScore({
      rating: 4.5,
      ratingsCount: 200,
      catalogMean: 46.4 / 13,
      priorWeight: 50,
    });

    expect(score).toBeCloseTo(
      (200 / 250) * 4.5 + (50 / 250) * (46.4 / 13),
      12
    );
    expect(score).toBeCloseTo(4.313846153846154, 10);
  });

  test("supports configurable prior weight and mean", () => {
    expect(
      computeBayesianScore({
        rating: 5,
        ratingsCount: 1,
        catalogMean: 4,
        priorWeight: 10,
      })
    ).toBeCloseTo(45 / 11, 12);
    expect(
      computeBayesianScore({
        rating: 5,
        ratingsCount: 1,
        catalogMean: 4,
        priorWeight: 50,
      })
    ).toBeCloseTo(205 / 51, 12);
  });
});

describe("getPopularBooks", () => {
  test("ranks qualifying works by Bayesian score and excludes low ratings counts", async () => {
    const rows = [
      makeRow("q-high-count", { rating: 4.5, ratingsCount: 200 }),
      makeRow("q-high-rating", { rating: 4.9, ratingsCount: 20 }),
      makeRow("q-tie-low", { rating: 4.0, ratingsCount: 30 }),
      makeRow("q-tie-high", { rating: 4.0, ratingsCount: 300 }),
      ...Array.from({ length: 8 }, (_, index) =>
        makeRow(`q-bulk-${String(index + 1).padStart(2, "0")}`, {
          rating: 3.0,
          ratingsCount: 10,
        })
      ),
      makeRow("sparse", { rating: 5.0, ratingsCount: 5 }),
    ];

    await withPopularRepository(rows, async (repository) => {
      const response = await getPopularBooks({ limit: 50 }, { repository });

      expect(response.basis).toBe("bayesian_rating");
      expect(response.items).toHaveLength(12);
      expect(response.items.map((item) => item.id)).not.toContain("sparse");
      expect(response.items.slice(0, 4).map((item) => item.id)).toEqual([
        "q-high-count",
        "q-high-rating",
        "q-tie-high",
        "q-tie-low",
      ]);
      expect(response.items.slice(4).map((item) => item.id)).toEqual([
        "q-bulk-01",
        "q-bulk-02",
        "q-bulk-03",
        "q-bulk-04",
        "q-bulk-05",
        "q-bulk-06",
        "q-bulk-07",
        "q-bulk-08",
      ]);
    });
  });

  test("breaks exact Bayesian score ties by ratings count descending", async () => {
    const rows = Array.from({ length: 12 }, (_, index) => {
      const count = 100 + index;
      return makeRow(`tie-${String(index).padStart(2, "0")}`, {
        rating: 4.0,
        ratingsCount: count,
      });
    });

    await withPopularRepository(rows, async (repository) => {
      const response = await getPopularBooks({ limit: 50 }, { repository });

      expect(response.basis).toBe("bayesian_rating");
      expect(response.items[0]!.id).toBe("tie-11");
      expect(response.items[0]!.ratingsCount).toBe(111);
      expect(response.items.at(-1)!.id).toBe("tie-00");
      expect(response.items.at(-1)!.ratingsCount).toBe(100);
      const counts = response.items.map((item) => item.ratingsCount ?? 0);
      expect(counts).toEqual([...counts].sort((left, right) => right - left));
    });
  });

  test("supports minimum ratings counts and configurable priors", async () => {
    const rows = [
      makeRow("small", { rating: 5.0, ratingsCount: 1 }),
      makeRow("large", { rating: 4.0, ratingsCount: 100 }),
    ];

    await withPopularRepository(rows, async (repository) => {
      const restricted = await getPopularBooks(
        { limit: 10, minRatings: 2, minQualifying: 1 },
        { repository }
      );
      expect(restricted.basis).toBe("bayesian_rating");
      expect(restricted.items.map((item) => item.id)).toEqual(["large"]);

      const optimisticPrior = await getPopularBooks(
        {
          limit: 10,
          minRatings: 1,
          minQualifying: 2,
          priorMean: 4,
          priorWeight: 10,
        },
        { repository }
      );
      expect(optimisticPrior.basis).toBe("bayesian_rating");
      expect(optimisticPrior.items.map((item) => item.id)).toEqual([
        "small",
        "large",
      ]);

      const pessimisticPrior = await getPopularBooks(
        {
          limit: 10,
          minRatings: 1,
          minQualifying: 2,
          priorMean: 1,
          priorWeight: 10,
        },
        { repository }
      );
      expect(pessimisticPrior.items.map((item) => item.id)).toEqual([
        "large",
        "small",
      ]);
    });
  });

  test("falls back to most-rated with a labeled basis when fewer than 12 qualify", async () => {
    const rows = [
      makeRow("fewest", { rating: 5.0, ratingsCount: 2 }),
      makeRow("most", { rating: 4.0, ratingsCount: 20 }),
      makeRow("some", { rating: 4.5, ratingsCount: 5 }),
      makeRow("unrated", {}),
    ];

    await withPopularRepository(rows, async (repository) => {
      const response = await getPopularBooks({ limit: 10 }, { repository });

      expect(response.basis).toBe("most_rated_fallback");
      expect(response.items.map((item) => item.id)).toEqual([
        "most",
        "some",
        "fewest",
      ]);
      expect(response.items.map((item) => item.id)).not.toContain("unrated");

      const limited = await getPopularBooks({ limit: 2 }, { repository });
      expect(limited.basis).toBe("most_rated_fallback");
      expect(limited.items.map((item) => item.id)).toEqual(["most", "some"]);
    });
  });

  test("supports category filtering and falls back when the category has too few qualifiers", async () => {
    const technologyRows = Array.from({ length: 12 }, (_, index) =>
      makeRow(`tech-${String(index).padStart(2, "0")}`, {
        rating: 4.5,
        ratingsCount: 100 + index,
        categories: ["technology"],
      })
    );
    const historyRows = [
      makeRow("history-more", {
        rating: 3.5,
        ratingsCount: 40,
        categories: ["history"],
      }),
      makeRow("history-fewer", {
        rating: 4.0,
        ratingsCount: 12,
        categories: ["history"],
      }),
    ];

    await withPopularRepository(
      [...technologyRows, ...historyRows],
      async (repository) => {
        const technology = await getPopularBooks(
          { limit: 3, category: "technology" },
          { repository }
        );
        expect(technology.basis).toBe("bayesian_rating");
        expect(technology.items).toHaveLength(3);
        expect(
          technology.items.every((item) => item.categories.includes("technology"))
        ).toBe(true);
        expect(technology.items[0]!.id).toBe("tech-11");

        const history = await getPopularBooks(
          { limit: 10, category: "history" },
          { repository }
        );
        expect(history.basis).toBe("most_rated_fallback");
        expect(history.items.map((item) => item.id)).toEqual([
          "history-more",
          "history-fewer",
        ]);
      }
    );
  });
});
