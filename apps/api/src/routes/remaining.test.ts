import { describe, expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { EmbeddingProvider } from "@semantic-books/embeddings";
import {
  BookRepository,
  createBookRow,
  normalizeTitle,
  type BookRow,
} from "@semantic-books/engine";
import {
  CategoriesResponseSchema,
  ErrorEnvelopeSchema,
  PopularBooksResponseSchema,
  SimilarBooksResponseSchema,
  type Work,
} from "@semantic-books/schemas";
import { createApp } from "../app";
import type { ApiRepository } from "../context";

function makeWork(id: string, overrides: Partial<Work> = {}): Work {
  const title = overrides.title ?? `Title ${id}`;
  return {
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
}

function makeRow(work: Work, embedding: number[]): BookRow {
  return createBookRow({
    work,
    normalizedTitle: normalizeTitle(work.title),
    embedding,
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

function makeSimilarityRows(): BookRow[] {
  return [
    makeRow(
      makeWork("source-work", {
        title: "Source Book",
        authors: ["Source Author"],
        categories: ["technology"],
        rating: 4.5,
        ratingsCount: 100,
        publishedYear: 2020,
      }),
      [1, 0]
    ),
    makeRow(
      makeWork("neighbor-identical", {
        title: "Identical Neighbor",
        authors: ["Neighbor Author"],
        categories: ["technology"],
        rating: 4.0,
        ratingsCount: 20,
        publishedYear: 2019,
      }),
      [1, 0]
    ),
    makeRow(
      makeWork("neighbor-close", {
        title: "History Neighbor",
        authors: ["History Author"],
        categories: ["history"],
        rating: 4.8,
        ratingsCount: 200,
        publishedYear: 2015,
      }),
      [0.8, 0.6]
    ),
    makeRow(
      makeWork("neighbor-other", {
        title: "Mystery Neighbor",
        categories: ["mystery"],
        publishedYear: 2010,
      }),
      [0, 1]
    ),
  ];
}

function makePopularRows(): BookRow[] {
  const technology = Array.from({ length: 12 }, (_, index) =>
    makeRow(
      makeWork(`tech-${String(index).padStart(2, "0")}`, {
        rating: 4.5,
        ratingsCount: 100 + index,
        categories: ["technology"],
      }),
      [1, 0]
    )
  );
  return [
    ...technology,
    makeRow(
      makeWork("history-more", {
        rating: 3.5,
        ratingsCount: 40,
        categories: ["history"],
      }),
      [1, 0]
    ),
    makeRow(
      makeWork("history-fewer", {
        rating: 4.0,
        ratingsCount: 12,
        categories: ["history"],
      }),
      [1, 0]
    ),
  ];
}

function makeProvider(): EmbeddingProvider {
  return {
    modelId: "fake-embedding-8b",
    dimensions: 2,
    async embedDocuments() {
      throw new Error("embedDocuments is not expected in these tests");
    },
    async embedQuery(text, templateVersion) {
      return {
        embedding: [1, 0],
        modelId: "fake-embedding-8b",
        dimensions: 2,
        templateVersion,
      };
    },
  };
}

async function withApiApp(
  rows: BookRow[],
  run: (app: ReturnType<typeof createApp>) => Promise<void>
): Promise<void> {
  const dir = await mkdtemp(join(tmpdir(), "semantic-books-api-remaining-"));
  const repository = await BookRepository.open({
    dbPath: dir,
    dimensions: 2,
  });
  try {
    await repository.upsert(rows);
    await run(createApp({ repository, provider: makeProvider() }));
  } finally {
    repository.close();
    await rm(dir, { recursive: true, force: true });
  }
}

describe("GET /api/books/:id/similar", () => {
  test("returns scored semantic neighbors excluding the source with pagination", async () => {
    await withApiApp(makeSimilarityRows(), async (app) => {
      const response = await app.request(
        "/api/books/source-work/similar"
      );

      expect(response.status).toBe(200);
      const body = SimilarBooksResponseSchema.parse(await response.json());
      expect(body.workId).toBe("source-work");
      expect(body.filters).toEqual({});
      expect(body.results).toHaveLength(3);
      expect(body.results.map((item) => item.book.id)).not.toContain(
        "source-work"
      );
      expect(body.results[0]!.book.id).toBe("neighbor-identical");
      expect(body.results[0]!.similarity).toBeCloseTo(1, 4);
      expect(
        body.results.every(
          (item) =>
            item.similarity !== null &&
            item.matchTypes.length === 1 &&
            item.matchTypes[0] === "semantic"
        )
      ).toBe(true);
      expect(body.pagination).toEqual({
        page: 1,
        limit: 20,
        total: 3,
        hasMore: false,
      });

      const pageTwo = await app.request(
        "/api/books/source-work/similar?page=2&limit=1"
      );
      expect(pageTwo.status).toBe(200);
      const pageBody = SimilarBooksResponseSchema.parse(await pageTwo.json());
      expect(pageBody.results).toHaveLength(1);
      expect(pageBody.pagination).toEqual({
        page: 2,
        limit: 1,
        total: 3,
        hasMore: true,
      });
    });
  });

  test("applies filters to similar results", async () => {
    await withApiApp(makeSimilarityRows(), async (app) => {
      const response = await app.request(
        "/api/books/source-work/similar?category=history&minRating=4.5"
      );

      expect(response.status).toBe(200);
      const body = SimilarBooksResponseSchema.parse(await response.json());
      expect(body.filters).toEqual({
        category: ["history"],
        minRating: 4.5,
      });
      expect(body.results.map((item) => item.book.id)).toEqual([
        "neighbor-close",
      ]);
      expect(body.results[0]!.similarity).toBeCloseTo(0.8, 4);
      expect(body.pagination).toEqual({
        page: 1,
        limit: 20,
        total: 1,
        hasMore: false,
      });
    });
  });

  test("returns a 404 envelope for an unknown source work", async () => {
    await withApiApp(makeSimilarityRows(), async (app) => {
      const response = await app.request("/api/books/missing/similar");

      expect(response.status).toBe(404);
      const body = ErrorEnvelopeSchema.parse(await response.json());
      expect(body.error).toMatchObject({
        code: "not_found",
        message: "Book not found",
      });
    });
  });

  test("returns 400 validation errors for invalid filter and pagination params", async () => {
    await withApiApp(makeSimilarityRows(), async (app) => {
      for (const path of [
        "/api/books/source-work/similar?page=0",
        "/api/books/source-work/similar?limit=51",
        "/api/books/source-work/similar?minRating=6",
        "/api/books/source-work/similar?yearFrom=2020&yearTo=2010",
      ]) {
        const response = await app.request(path);
        expect(response.status, path).toBe(400);
        const body = ErrorEnvelopeSchema.parse(await response.json());
        expect(body.error.code).toBe("invalid_request");
        expect(body.error.details).toBeDefined();
      }
    });
  });
});

describe("GET /api/books/popular", () => {
  test("returns ordered Bayesian popular items with basis and supports category/limit", async () => {
    await withApiApp(makePopularRows(), async (app) => {
      const response = await app.request(
        "/api/books/popular?limit=3&category=technology"
      );

      expect(response.status).toBe(200);
      const body = PopularBooksResponseSchema.parse(await response.json());
      expect(body.basis).toBe("bayesian_rating");
      expect(body.items).toHaveLength(3);
      expect(body.items[0]!.id).toBe("tech-11");
      expect(
        body.items.every((item) => item.categories.includes("technology"))
      ).toBe(true);
    });
  });

  test("returns most_rated_fallback for sparse categories", async () => {
    await withApiApp(makePopularRows(), async (app) => {
      const response = await app.request(
        "/api/books/popular?limit=10&category=history"
      );

      expect(response.status).toBe(200);
      const body = PopularBooksResponseSchema.parse(await response.json());
      expect(body.basis).toBe("most_rated_fallback");
      expect(body.items.map((item) => item.id)).toEqual([
        "history-more",
        "history-fewer",
      ]);
    });
  });

  test("returns 400 validation errors for invalid popular params", async () => {
    await withApiApp(makePopularRows(), async (app) => {
      for (const path of [
        "/api/books/popular?limit=0",
        "/api/books/popular?limit=51",
        "/api/books/popular?limit=abc",
        "/api/books/popular?category=",
      ]) {
        const response = await app.request(path);
        expect(response.status, path).toBe(400);
        const body = ErrorEnvelopeSchema.parse(await response.json());
        expect(body.error.code).toBe("invalid_request");
      }
    });
  });
});

describe("GET /api/categories", () => {
  test("returns categories with labels and counts", async () => {
    await withApiApp(makeSimilarityRows(), async (app) => {
      const response = await app.request("/api/categories");

      expect(response.status).toBe(200);
      const body = CategoriesResponseSchema.parse(await response.json());
      const bySlug = new Map(
        body.categories.map((category) => [category.slug, category])
      );
      expect(body.categories).toHaveLength(15);
      expect(bySlug.get("technology")).toEqual({
        slug: "technology",
        label: "Technology",
        count: 2,
      });
      expect(bySlug.get("history")).toEqual({
        slug: "history",
        label: "History",
        count: 1,
      });
      expect(bySlug.get("mystery")?.count).toBe(1);
      expect(bySlug.get("poetry")?.count).toBe(0);
    });
  });
});

describe("shared error envelope", () => {
  test("maps unknown repository failures to a non-leaking 500 envelope", async () => {
    const secret = "database-password-should-not-leak";
    const failingRepository: ApiRepository = {
      async getById() {
        throw new Error(secret);
      },
      async findByNormalizedTitle() {
        throw new Error(secret);
      },
      async findByIsbn() {
        throw new Error(secret);
      },
      async query() {
        throw new Error(secret);
      },
      async vectorSearch() {
        throw new Error(secret);
      },
      async fullTextSearch() {
        throw new Error(secret);
      },
    };
    const app = createApp({
      repository: failingRepository,
      provider: makeProvider(),
    });

    for (const path of [
      "/api/books/popular",
      "/api/categories",
      "/api/books/source-work/similar",
    ]) {
      const response = await app.request(path);
      expect(response.status, path).toBe(500);
      const body = ErrorEnvelopeSchema.parse(await response.json());
      expect(body.error).toEqual({
        code: "internal_error",
        message: "Internal server error",
      });
      expect(JSON.stringify(body)).not.toContain(secret);
    }
  });
});
