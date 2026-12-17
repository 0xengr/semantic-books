import { describe, expect, test } from "bun:test";
import {
  createBookRow,
  normalizeTitle,
  type BookRow,
} from "@semantic-books/engine";
import type { EmbeddingProvider } from "@semantic-books/embeddings";
import {
  BookDetailResponseSchema,
  ErrorEnvelopeSchema,
  SearchResponseSchema,
  type Work,
} from "@semantic-books/schemas";
import { createApp } from "../app";
import { createApiContext, type ApiContext, type ApiRepository } from "../context";

function makeWork(overrides: Partial<Work> = {}): Work {
  const title = overrides.title ?? "Reliable Software";
  const id = overrides.id ?? "work-software";
  return {
    id,
    title,
    authors: ["Ada Lovelace"],
    description: "A practical guide to software engineering and testing.",
    categories: ["technology"],
    subjects: ["Software Engineering"],
    keywords: ["software"],
    publisher: "Example Press",
    publishedDate: "2020-01-01",
    publishedYear: 2020,
    isbn10: ["0306406152"],
    isbn13: ["9780306406157"],
    language: "en",
    coverUrl: "https://example.test/cover.jpg",
    rating: 4.6,
    ratingsCount: 100,
    editions: [
      {
        editionId: "ed-1",
        title: "Reliable Software First Edition",
        isbn10: ["0306406152"],
        isbn13: ["9780306406157"],
        publisher: "Example Press",
        publishedDate: "2020-01-01",
        source: "open_library",
        sourceUrl: "https://openlibrary.org/books/OL1M",
      },
    ],
    identifiers: { openLibraryWorkId: "OL1W" },
    provenance: [
      {
        source: "open_library",
        sourceId: "OL1W",
        sourceUrl: "https://openlibrary.org/works/OL1W",
        fields: ["title", "authors", "editions"],
        license: "CC0",
        attribution: "Open Library",
      },
    ],
    source: "open_library",
    sourceUrl: "https://openlibrary.org/works/OL1W",
    license: "CC0",
    attribution: "Open Library",
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-02T00:00:00.000Z",
    ...overrides,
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

function makeFixture() {
  const softwareWork = makeWork();
  const software2Work = makeWork({
    id: "work-software-2",
    title: "Software Craft",
    authors: ["Barbara Liskov"],
    description: "Software design patterns and architecture.",
    categories: ["technology"],
    subjects: ["Software Design"],
    publishedYear: 2018,
    rating: 4.2,
    ratingsCount: 50,
    isbn10: [],
    isbn13: [],
    editions: [],
    identifiers: {},
    provenance: [],
  });
  const gardenWork = makeWork({
    id: "work-garden",
    title: "Garden Guide",
    authors: ["Alan Turing"],
    description: "Growing tomatoes in soil with garden design.",
    categories: ["self-improvement"],
    subjects: ["Gardening"],
    keywords: ["garden"],
    publishedYear: 2015,
    rating: 4.8,
    ratingsCount: 200,
    isbn10: [],
    isbn13: [],
    editions: [],
    identifiers: {},
    provenance: [],
  });
  return {
    works: { softwareWork, software2Work, gardenWork },
    rows: [
      makeRow(softwareWork, [1, 0]),
      makeRow(software2Work, [0.8, 0.6]),
      makeRow(gardenWork, [0, 1]),
    ],
  };
}

function makeFakeRepository(rows: BookRow[]): ApiRepository {
  return {
    async getById(id) {
      return rows.find((row) => row.id === id) ?? null;
    },
    async findByNormalizedTitle(normalizedTitle) {
      return rows.filter((row) => row.normalizedTitle === normalizedTitle);
    },
    async findByIsbn(isbn) {
      return rows.filter(
        (row) => row.isbn10.includes(isbn) || row.isbn13.includes(isbn)
      );
    },
    async query() {
      return [...rows];
    },
    async vectorSearch(vector, options = {}) {
      const limit = options.limit ?? rows.length;
      return rows
        .map((row) => ({
          row,
          similarity: rows.length > 0 ? cosineSimilarity(vector, row.embedding) : 0,
        }))
        .sort((left, right) => right.similarity - left.similarity)
        .slice(0, limit);
    },
    async fullTextSearch(queryText, options = {}) {
      const limit = options.limit ?? rows.length;
      const terms = queryText
        .toLowerCase()
        .split(/\s+/)
        .filter((term) => term !== "");
      return rows
        .filter((row) => {
          const text = row.searchText.toLowerCase();
          return terms.some((term) => text.includes(term));
        })
        .slice(0, limit)
        .map((row, index) => ({ row, score: 10 - index }));
    },
  };
}

function cosineSimilarity(left: number[], right: number[]): number {
  let dot = 0;
  let leftNorm = 0;
  let rightNorm = 0;
  for (let index = 0; index < left.length; index += 1) {
    const l = left[index] ?? 0;
    const r = right[index] ?? 0;
    dot += l * r;
    leftNorm += l * l;
    rightNorm += r * r;
  }
  if (leftNorm === 0 || rightNorm === 0) {
    return 0;
  }
  return dot / Math.sqrt(leftNorm * rightNorm);
}

function makeProvider(
  options: { vector?: number[]; error?: Error } = {}
): { provider: EmbeddingProvider; calls: string[] } {
  const dimensions = 2;
  const calls: string[] = [];
  const provider: EmbeddingProvider = {
    modelId: "fake-embedding-8b",
    dimensions,
    async embedDocuments() {
      throw new Error("embedDocuments is not expected in API tests");
    },
    async embedQuery(text, templateVersion) {
      calls.push(text);
      if (options.error !== undefined) {
        throw options.error;
      }
      return {
        embedding: [...(options.vector ?? [0, 1])],
        modelId: "fake-embedding-8b",
        dimensions,
        templateVersion,
      };
    },
  };
  return { provider, calls };
}

function makeTestContext(options: {
  provider?: EmbeddingProvider;
} = {}): ApiContext {
  const { rows } = makeFixture();
  return {
    repository: makeFakeRepository(rows),
    provider: options.provider ?? makeProvider().provider,
  };
}

function makeTestApp(options: { provider?: EmbeddingProvider } = {}) {
  return createApp(makeTestContext(options));
}

describe("GET /api/books/search", () => {
  test("returns auto mode exact hits and hybrid alternatives using the shared contract", async () => {
    const app = makeTestApp();

    const response = await app.request(
      "/api/books/search?q=Reliable%20Software"
    );

    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toContain("application/json");
    const body = SearchResponseSchema.parse(await response.json());
    expect(body).toMatchObject({
      query: "Reliable Software",
      mode: "auto",
      retrievalMode: "hybrid",
      exactMatch: {
        status: "matched",
        queryKind: "title",
        workIds: ["work-software"],
      },
    });
    expect(body.results[0]).toMatchObject({
      book: { id: "work-software" },
      similarity: null,
      matchTypes: ["exact"],
    });
    expect(body.results.slice(1).map((item) => item.book.id)).not.toContain(
      "work-software"
    );
    expect(body.results.slice(1).every((item) => item.similarity !== null))
      .toBe(true);
    expect(body.pagination).toEqual({
      page: 1,
      limit: 20,
      total: body.results.length,
      hasMore: false,
    });
  });

  test("returns lexical mode results without embedding calls and with pagination", async () => {
    const { provider, calls } = makeProvider();
    const app = makeTestApp({ provider });

    const response = await app.request(
      "/api/books/search?q=software&mode=lexical&page=1&limit=1"
    );

    expect(response.status).toBe(200);
    const body = SearchResponseSchema.parse(await response.json());
    expect(body.retrievalMode).toBe("lexical");
    expect(body.exactMatch.status).toBe("not_in_catalog");
    expect(body.results).toHaveLength(1);
    expect(body.results[0]!.similarity).toBeNull();
    expect(body.results[0]!.matchTypes).toEqual(["lexical"]);
    expect(body.pagination).toEqual({
      page: 1,
      limit: 1,
      total: 2,
      hasMore: true,
    });
    expect(calls).toEqual([]);
  });

  test("parses repeated and comma-separated categories for semantic searches", async () => {
    const { provider, calls } = makeProvider({ vector: [0, 1] });
    const app = makeTestApp({ provider });

    const response = await app.request(
      "/api/books/search?q=garden%20tomatoes&mode=semantic&category=mystery,history&category=poetry&limit=5"
    );

    expect(response.status).toBe(200);
    const body = SearchResponseSchema.parse(await response.json());
    expect(body.mode).toBe("semantic");
    expect(body.retrievalMode).toBe("semantic");
    expect(body.exactMatch).toEqual({
      status: "not_applicable",
      queryKind: null,
      workIds: [],
    });
    expect(body.filters).toEqual({
      category: ["mystery", "history", "poetry"],
    });
    expect(body.results.every((item) => item.similarity !== null)).toBe(true);
    expect(body.results.every((item) => item.matchTypes.join() === "semantic"))
      .toBe(true);
    expect(calls).toEqual([
      "Instruct: Given a web search query, retrieve relevant passages that answer the query\nQuery: garden tomatoes",
    ]);
  });

  test("returns 400 structured validation errors for invalid query parameters", async () => {
    const { provider, calls } = makeProvider();
    const app = makeTestApp({ provider });

    for (const path of [
      "/api/books/search",
      "/api/books/search?q=book&minRating=6",
      "/api/books/search?q=book&page=0",
      "/api/books/search?q=book&mode=unknown",
    ]) {
      const response = await app.request(path);
      expect(response.status, path).toBe(400);
      const body = ErrorEnvelopeSchema.parse(await response.json());
      expect(body.error.code).toBe("invalid_request");
      expect(body.error.details).toBeDefined();
    }
    expect(calls).toEqual([]);
  });

  test("maps embedding provider failures to a retryable 502 without leaking secrets", async () => {
    const secret = "super-secret-api-key-value";
    const { provider } = makeProvider({
      error: new Error(`upstream failed with ${secret}`),
    });
    const app = makeTestApp({ provider });

    const response = await app.request(
      "/api/books/search?q=meaningful%20garden&mode=semantic"
    );

    expect(response.status).toBe(502);
    const body = ErrorEnvelopeSchema.parse(await response.json());
    expect(body.error).toMatchObject({
      code: "embedding_upstream_error",
      details: { retryable: true },
    });
    expect(JSON.stringify(body)).not.toContain(secret);
  });
});

describe("GET /api/books/:id", () => {
  test("returns the full work with editions and provenance", async () => {
    const { works, rows } = makeFixture();
    const app = createApp({
      repository: makeFakeRepository(rows),
      provider: makeProvider().provider,
    });

    const response = await app.request("/api/books/work-software");

    expect(response.status).toBe(200);
    const body = BookDetailResponseSchema.parse(await response.json());
    expect(body).toEqual(works.softwareWork);
    expect(body.editions).toHaveLength(1);
    expect(body.provenance[0]!.fields).toContain("editions");
  });

  test("returns a 404 error envelope for an unknown work", async () => {
    const app = makeTestApp();

    const response = await app.request("/api/books/missing-work");

    expect(response.status).toBe(404);
    const body = ErrorEnvelopeSchema.parse(await response.json());
    expect(body.error).toMatchObject({
      code: "not_found",
      message: "Book not found",
    });
  });
});

describe("createApiContext", () => {
  test("returns injected repository and provider dependencies", async () => {
    const { provider } = makeProvider();
    const repository = makeFakeRepository(makeFixture().rows);

    const context = await createApiContext({ repository, provider });

    expect(context.repository).toBe(repository);
    expect(context.provider).toBe(provider);
  });
});
