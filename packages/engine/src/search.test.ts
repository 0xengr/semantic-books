import { describe, expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  QUERY_TEMPLATE_VERSION,
  renderQuery,
  type EmbeddingProvider,
} from "@semantic-books/embeddings";
import type { Work } from "@semantic-books/schemas";
import { normalizeTitle } from "./query-normalize";
import { BookRepository } from "./repository";
import { createBookRow, type BookRow } from "./schema";
import {
  SEARCH_RESULT_WINDOW,
  searchBooks,
  type SearchRepository,
} from "./search";

interface ProviderCall {
  text: string;
  templateVersion: string;
}

function makeSearchProvider(
  options: {
    vector?: number[];
    dimensions?: number;
    fail?: boolean;
  } = {}
): { provider: EmbeddingProvider; calls: ProviderCall[] } {
  const dimensions = options.dimensions ?? 2;
  const vector = options.vector ?? [1, 0];
  const calls: ProviderCall[] = [];
  const provider: EmbeddingProvider = {
    modelId: "fake-embedding-8b",
    dimensions,
    async embedDocuments() {
      throw new Error("embedDocuments is not used by searchBooks");
    },
    async embedQuery(text, templateVersion) {
      calls.push({ text, templateVersion });
      if (options.fail) {
        throw new Error("simulated embedding failure");
      }
      return {
        embedding: [...vector],
        modelId: "fake-embedding-8b",
        dimensions,
        templateVersion,
      };
    },
  };
  return { provider, calls };
}

function makeRow(
  id: string,
  title: string,
  overrides: Partial<Work>,
  embedding: number[]
): BookRow {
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

function makeFixtureRows(): BookRow[] {
  return [
    makeRow(
      "work-software",
      "Reliable Software",
      {
        authors: ["Ada Lovelace"],
        publisher: "Example Press",
        description:
          "A practical guide to software engineering and testing.",
        categories: ["technology"],
        subjects: ["Software Engineering"],
        keywords: ["software"],
        publishedDate: "2020-01-01",
        publishedYear: 2020,
        isbn10: ["0306406152"],
        isbn13: ["9780306406157"],
        rating: 4.6,
        ratingsCount: 100,
      },
      [1, 0]
    ),
    makeRow(
      "work-software-2",
      "Software Craft",
      {
        authors: ["Barbara Liskov"],
        publisher: "Other Press",
        description: "Software design patterns and architecture.",
        categories: ["technology"],
        subjects: ["Software Design"],
        keywords: ["software"],
        publishedDate: "2018-01-01",
        publishedYear: 2018,
        rating: 4.2,
        ratingsCount: 50,
      },
      [0.8, 0.6]
    ),
    makeRow(
      "work-garden",
      "Garden Guide",
      {
        authors: ["Alan Turing"],
        publisher: "Example Press",
        description: "Growing tomatoes in soil with garden design.",
        categories: ["self-improvement"],
        subjects: ["Gardening"],
        keywords: ["garden"],
        publishedDate: "2015-01-01",
        publishedYear: 2015,
        rating: 4.8,
        ratingsCount: 200,
      },
      [0, 1]
    ),
    makeRow(
      "work-history",
      "A History of Science",
      {
        authors: ["Ada Lovelace"],
        publisher: "History House",
        description: "A history of scientific discovery and ideas.",
        categories: ["history"],
        subjects: ["Science"],
        publishedDate: "2012-01-01",
        publishedYear: 2012,
        rating: 4.0,
        ratingsCount: 30,
      },
      [0.6, 0.8]
    ),
    makeRow(
      "work-mystery",
      "Silent Witness",
      {
        authors: ["Grace Hopper"],
        publisher: "Mystery House",
        description: "A mystery novel about a missing witness.",
        categories: ["mystery"],
        subjects: ["Mystery"],
        publishedDate: "2010-01-01",
        publishedYear: 2010,
      },
      [0.6, 0.8]
    ),
  ];
}

async function withSearchRepository(
  run: (repository: BookRepository) => Promise<void>
): Promise<void> {
  const dir = await mkdtemp(join(tmpdir(), "semantic-books-search-"));
  const repository = await BookRepository.open({
    dbPath: dir,
    dimensions: 2,
  });
  try {
    await repository.upsert(makeFixtureRows());
    await run(repository);
  } finally {
    repository.close();
    await rm(dir, { recursive: true, force: true });
  }
}

function makeLargeFakeRepository(count = 60): {
  repository: SearchRepository;
  rows: BookRow[];
} {
  const rows = Array.from({ length: count }, (_, index) => {
    const id = `row-${String(index).padStart(2, "0")}`;
    return makeRow(id, `Title ${id}`, {}, [1, 0]);
  });

  const repository: SearchRepository = {
    async findByNormalizedTitle() {
      return [];
    },
    async findByIsbn() {
      return [];
    },
    async query() {
      return [];
    },
    async vectorSearch(_vector, options = {}) {
      const limit = options.limit ?? rows.length;
      return rows.slice(0, limit).map((row, index) => ({
        row,
        similarity: 1 - index / 100,
      }));
    },
    async fullTextSearch() {
      return [];
    },
  };

  return { repository, rows };
}

describe("searchBooks", () => {
  test("auto mode places exact title first and excludes it from hybrid alternatives", async () => {
    await withSearchRepository(async (repository) => {
      const { provider } = makeSearchProvider();

      const response = await searchBooks(
        { q: "Reliable Software" },
        { repository, provider }
      );

      expect(response).toMatchObject({
        query: "Reliable Software",
        mode: "auto",
        retrievalMode: "hybrid",
        exactMatch: {
          status: "matched",
          queryKind: "title",
          workIds: ["work-software"],
        },
        filters: {},
      });
      expect(response.results[0]).toMatchObject({
        book: { id: "work-software" },
        similarity: null,
        matchTypes: ["exact"],
      });
      const alternatives = response.results.slice(1);
      expect(alternatives.map((item) => item.book.id)).not.toContain(
        "work-software"
      );
      expect(alternatives.length).toBe(4);
      expect(
        alternatives.every(
          (item) =>
            item.similarity !== null && item.matchTypes.includes("semantic")
        )
      ).toBe(true);
      expect(response.pagination).toEqual({
        page: 1,
        limit: 20,
        total: 5,
        hasMore: false,
      });
    });
  });

  test("auto mode returns exact hits with filtered hybrid alternatives and dedupes them", async () => {
    await withSearchRepository(async (repository) => {
      const { provider } = makeSearchProvider();

      const response = await searchBooks(
        { q: "Reliable Software", category: ["technology"] },
        { repository, provider }
      );

      expect(response.exactMatch).toEqual({
        status: "matched",
        queryKind: "title",
        workIds: ["work-software"],
      });
      expect(response.results.map((item) => item.book.id)).toEqual([
        "work-software",
        "work-software-2",
      ]);
      expect(response.results[0]!.matchTypes).toEqual(["exact"]);
      expect(response.results[1]!.similarity).not.toBeNull();
      expect(response.filters).toEqual({ category: ["technology"] });
    });
  });

  test("reports not_in_catalog for missing exact titles with hybrid alternatives", async () => {
    await withSearchRepository(async (repository) => {
      const { provider } = makeSearchProvider();

      const response = await searchBooks(
        { q: "Nonexistent Title" },
        { repository, provider }
      );

      expect(response.retrievalMode).toBe("hybrid");
      expect(response.exactMatch).toEqual({
        status: "not_in_catalog",
        queryKind: "title",
        workIds: [],
      });
      expect(response.results).toHaveLength(5);
      expect(
        response.results.every(
          (item) =>
            item.similarity !== null &&
            !item.matchTypes.includes("exact") &&
            item.matchTypes.includes("semantic")
        )
      ).toBe(true);
    });
  });

  test("reports excluded_by_filters distinctly when filters reject an exact title", async () => {
    await withSearchRepository(async (repository) => {
      const { provider } = makeSearchProvider();

      const response = await searchBooks(
        { q: "Reliable Software", category: ["mystery"] },
        { repository, provider }
      );

      expect(response.exactMatch).toEqual({
        status: "excluded_by_filters",
        queryKind: "title",
        workIds: [],
      });
      expect(response.results.map((item) => item.book.id)).toEqual([
        "work-mystery",
      ]);
      expect(response.results[0]!.similarity).not.toBeNull();
      expect(response.results[0]!.matchTypes).toEqual(["semantic"]);
    });
  });

  test("paginates exact hits ahead of hybrid alternatives", async () => {
    await withSearchRepository(async (repository) => {
      const { provider } = makeSearchProvider();

      const firstPage = await searchBooks(
        { q: "Reliable Software", page: 1, limit: 1 },
        { repository, provider }
      );
      expect(firstPage.results).toHaveLength(1);
      expect(firstPage.results[0]).toMatchObject({
        book: { id: "work-software" },
        matchTypes: ["exact"],
      });
      expect(firstPage.pagination).toEqual({
        page: 1,
        limit: 1,
        total: 5,
        hasMore: true,
      });

      const secondPage = await searchBooks(
        { q: "Reliable Software", page: 2, limit: 1 },
        { repository, provider }
      );
      expect(secondPage.results).toHaveLength(1);
      expect(secondPage.results[0]!.book.id).not.toBe("work-software");
      expect(secondPage.results[0]!.similarity).not.toBeNull();
      expect(secondPage.pagination).toEqual({
        page: 2,
        limit: 1,
        total: 5,
        hasMore: true,
      });
    });
  });

  test("lexical mode uses exact tier and boosted BM25 without embeddings", async () => {
    await withSearchRepository(async (repository) => {
      const { provider, calls } = makeSearchProvider({ fail: true });

      const authorResponse = await searchBooks(
        { q: "Ada Lovelace", mode: "lexical" },
        { repository, provider }
      );
      expect(authorResponse.retrievalMode).toBe("lexical");
      expect(authorResponse.exactMatch).toEqual({
        status: "not_in_catalog",
        queryKind: "title",
        workIds: [],
      });
      expect(
        authorResponse.results.map((item) => item.book.id).sort()
      ).toEqual(["work-history", "work-software"]);
      expect(
        authorResponse.results.every(
          (item) =>
            item.similarity === null &&
            item.matchTypes.length === 1 &&
            item.matchTypes[0] === "lexical"
        )
      ).toBe(true);

      const publisherResponse = await searchBooks(
        { q: "Example Press", mode: "lexical" },
        { repository, provider }
      );
      expect(
        publisherResponse.results
          .slice(0, 2)
          .map((item) => item.book.id)
          .sort()
      ).toEqual(["work-garden", "work-software"]);
      expect(publisherResponse.results[2]!.book.id).toBe("work-software-2");
      expect(publisherResponse.results.every((item) => item.similarity === null))
        .toBe(true);

      const exactResponse = await searchBooks(
        { q: "Reliable Software", mode: "lexical" },
        { repository, provider }
      );
      expect(exactResponse.exactMatch.status).toBe("matched");
      expect(exactResponse.results[0]).toMatchObject({
        book: { id: "work-software" },
        similarity: null,
        matchTypes: ["exact"],
      });
      const resultIds = exactResponse.results.map((item) => item.book.id);
      expect(new Set(resultIds).size).toBe(resultIds.length);
      expect(exactResponse.results.every((item) => item.similarity === null))
        .toBe(true);

      const filtered = await searchBooks(
        { q: "software", mode: "lexical", minRating: 4.3 },
        { repository, provider }
      );
      expect(filtered.results.map((item) => item.book.id)).toEqual([
        "work-software",
      ]);
      expect(filtered.results[0]!.similarity).toBeNull();
      expect(filtered.filters).toEqual({ minRating: 4.3 });

      expect(calls).toEqual([]);
    });
  });

  test("semantic mode uses vectors only, reports similarity, and respects filters", async () => {
    await withSearchRepository(async (repository) => {
      const { provider, calls } = makeSearchProvider({ vector: [0, 1] });

      const response = await searchBooks(
        { q: "  garden   tomatoes ", mode: "semantic" },
        { repository, provider }
      );

      expect(response).toMatchObject({
        mode: "semantic",
        retrievalMode: "semantic",
        exactMatch: {
          status: "not_applicable",
          queryKind: null,
          workIds: [],
        },
      });
      expect(response.results).toHaveLength(5);
      expect(response.results[0]!.book.id).toBe("work-garden");
      expect(response.results[0]!.similarity).toBeCloseTo(1, 5);
      expect(
        response.results.every(
          (item) =>
            item.similarity !== null &&
            item.matchTypes.length === 1 &&
            item.matchTypes[0] === "semantic"
        )
      ).toBe(true);
      expect(calls).toEqual([
        {
          text: renderQuery("garden tomatoes"),
          templateVersion: QUERY_TEMPLATE_VERSION,
        },
      ]);

      const filtered = await searchBooks(
        {
          q: "garden tomatoes",
          mode: "semantic",
          category: ["mystery"],
        },
        { repository, provider }
      );
      expect(filtered.results.map((item) => item.book.id)).toEqual([
        "work-mystery",
      ]);
      expect(filtered.results[0]!.similarity).not.toBeNull();
      expect(filtered.results[0]!.matchTypes).toEqual(["semantic"]);
    });
  });

  test("filter-only requests use browse mode with rating order and unrated last", async () => {
    await withSearchRepository(async (repository) => {
      const { provider, calls } = makeSearchProvider({ fail: true });

      const technology = await searchBooks(
        { category: ["technology"] },
        { repository, provider }
      );
      expect(technology).toMatchObject({
        query: "",
        mode: "auto",
        retrievalMode: "browse",
        exactMatch: {
          status: "not_applicable",
          queryKind: null,
          workIds: [],
        },
        filters: { category: ["technology"] },
      });
      expect(technology.results.map((item) => item.book.id)).toEqual([
        "work-software",
        "work-software-2",
      ]);
      expect(
        technology.results.every(
          (item) =>
            item.similarity === null &&
            item.matchTypes.length === 1 &&
            item.matchTypes[0] === "lexical"
        )
      ).toBe(true);
      expect(technology.pagination).toEqual({
        page: 1,
        limit: 20,
        total: 2,
        hasMore: false,
      });

      const allRated = await searchBooks(
        { yearFrom: 2000 },
        { repository, provider }
      );
      expect(allRated.retrievalMode).toBe("browse");
      expect(allRated.results.map((item) => item.book.id)).toEqual([
        "work-garden",
        "work-software",
        "work-software-2",
        "work-history",
        "work-mystery",
      ]);
      const mystery = allRated.results.find(
        (item) => item.book.id === "work-mystery"
      )!;
      expect("rating" in mystery.book).toBe(false);
      expect("ratingsCount" in mystery.book).toBe(false);

      const byAuthor = await searchBooks(
        { author: "lovelace" },
        { repository, provider }
      );
      expect(byAuthor.results.map((item) => item.book.id)).toEqual([
        "work-software",
        "work-history",
      ]);

      const semanticFilterOnly = await searchBooks(
        { mode: "semantic", category: ["history"] },
        { repository, provider }
      );
      expect(semanticFilterOnly.retrievalMode).toBe("browse");
      expect(semanticFilterOnly.results.map((item) => item.book.id)).toEqual([
        "work-history",
      ]);
      expect(calls).toEqual([]);
    });
  });

  test("paginates lexical results with correct total and hasMore", async () => {
    await withSearchRepository(async (repository) => {
      const { provider, calls } = makeSearchProvider({ fail: true });

      const pageOne = await searchBooks(
        { q: "software", mode: "lexical", page: 1, limit: 1 },
        { repository, provider }
      );
      expect(pageOne.results).toHaveLength(1);
      expect(pageOne.pagination).toEqual({
        page: 1,
        limit: 1,
        total: 2,
        hasMore: true,
      });

      const pageTwo = await searchBooks(
        { q: "software", mode: "lexical", page: 2, limit: 1 },
        { repository, provider }
      );
      expect(pageTwo.results).toHaveLength(1);
      expect(pageTwo.results[0]!.book.id).not.toBe(pageOne.results[0]!.book.id);
      expect(pageTwo.pagination).toEqual({
        page: 2,
        limit: 1,
        total: 2,
        hasMore: false,
      });

      const beyond = await searchBooks(
        { q: "software", mode: "lexical", page: 3, limit: 1 },
        { repository, provider }
      );
      expect(beyond.results).toEqual([]);
      expect(beyond.pagination).toEqual({
        page: 3,
        limit: 1,
        total: 2,
        hasMore: false,
      });
      expect(calls).toEqual([]);
    });
  });

  test("caps the retrieval window at 50 and paginates within it", async () => {
    const { repository, rows } = makeLargeFakeRepository(60);
    const { provider } = makeSearchProvider();

    expect(SEARCH_RESULT_WINDOW).toBe(50);

    const pageOne = await searchBooks(
      { q: "anything", mode: "semantic", page: 1, limit: 20 },
      { repository, provider }
    );
    expect(pageOne.results).toHaveLength(20);
    expect(pageOne.results[0]!.book.id).toBe(rows[0]!.id);
    expect(pageOne.pagination).toEqual({
      page: 1,
      limit: 20,
      total: 50,
      hasMore: true,
    });

    const pageThree = await searchBooks(
      { q: "anything", mode: "semantic", page: 3, limit: 20 },
      { repository, provider }
    );
    expect(pageThree.results).toHaveLength(10);
    expect(pageThree.pagination).toEqual({
      page: 3,
      limit: 20,
      total: 50,
      hasMore: false,
    });

    const pageFour = await searchBooks(
      { q: "anything", mode: "semantic", page: 4, limit: 20 },
      { repository, provider }
    );
    expect(pageFour.results).toEqual([]);
    expect(pageFour.pagination).toEqual({
      page: 4,
      limit: 20,
      total: 50,
      hasMore: false,
    });
  });

  test("rejects invalid filters and pagination bounds explicitly", async () => {
    const { repository } = makeLargeFakeRepository(1);
    const { provider } = makeSearchProvider();

    const cases: Array<[unknown, string]> = [
      [{ q: "query", minRating: 6 }, "minRating"],
      [{ q: "query", minRating: 4.5, maxRating: 4 }, "maxRating"],
      [{ q: "query", yearFrom: 2020, yearTo: 2010 }, "yearTo"],
      [{ q: "query", page: 0 }, "page"],
      [{ q: "query", limit: 51 }, "limit"],
      [{}, "q"],
    ];

    for (const [input, path] of cases) {
      let caught: unknown;
      try {
        await searchBooks(input, { repository, provider });
      } catch (error) {
        caught = error;
      }
      expect(caught).toBeDefined();
      const issues = (
        caught as { issues?: Array<{ path?: Array<string | number> }> }
      ).issues;
      expect(issues?.some((issue) => issue.path?.[0] === path)).toBe(true);
    }
  });
});
