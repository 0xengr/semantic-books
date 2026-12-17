import { describe, expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Work } from "@semantic-books/schemas";
import {
  HYBRID_RESULT_LIMIT,
  RETRIEVAL_DEPTH,
  boostLexicalHits,
  fuseHybridResults,
  retrieveHybrid,
  retrieveLexicalCandidates,
  retrieveVectorCandidates,
  type HybridSearchRepository,
} from "./hybrid";
import { BookRepository } from "./repository";
import type { BookTextSearchHit, BookVectorSearchHit } from "./repository";
import { createBookRow, type BookRow } from "./schema";

function makeBookRow(id: string, overrides: Partial<Work> = {}): BookRow {
  const work: Work = {
    id,
    title: `Title ${id}`,
    authors: ["Other Writer"],
    description: `Description for ${id}`,
    categories: ["technology"],
    subjects: [],
    keywords: [],
    publisher: "Other Press",
    publishedYear: 2020,
    isbn10: [],
    isbn13: [],
    language: "en",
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
    normalizedTitle: work.title.toLowerCase(),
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

function semanticHit(row: BookRow, similarity: number): BookVectorSearchHit {
  return { row, similarity };
}

function lexicalHit(row: BookRow, score = 1): BookTextSearchHit {
  return { row, score };
}

describe("boostLexicalHits", () => {
  test("moves exact normalized author matches ahead of other lexical hits while preserving order", () => {
    const hits = [
      lexicalHit(makeBookRow("one")),
      lexicalHit(makeBookRow("two", { authors: ["Ada Lovelace"] })),
      lexicalHit(makeBookRow("three")),
      lexicalHit(makeBookRow("four", { authors: ["Ada Lovelace Society"] })),
    ];

    const boosted = boostLexicalHits("ADA lovelace", hits);

    expect(boosted.map((hit) => hit.row.id)).toEqual([
      "two",
      "one",
      "three",
      "four",
    ]);
    expect(hits.map((hit) => hit.row.id)).toEqual([
      "one",
      "two",
      "three",
      "four",
    ]);
  });

  test("moves exact normalized publisher matches ahead of other lexical hits", () => {
    const hits = [
      lexicalHit(makeBookRow("one")),
      lexicalHit(makeBookRow("two", { publisher: "Example Press" })),
      lexicalHit(makeBookRow("three", { publisher: "Example Press Ltd" })),
    ];

    const boosted = boostLexicalHits("  example   press! ", hits);

    expect(boosted.map((hit) => hit.row.id)).toEqual(["two", "one", "three"]);
  });

  test("leaves an empty query unchanged", () => {
    const hits = [lexicalHit(makeBookRow("one")), lexicalHit(makeBookRow("two"))];
    expect(boostLexicalHits("   ", hits)).toEqual(hits);
  });
});

describe("fuseHybridResults", () => {
  test("preserves semantic similarity only for semantic hits and reports match types", () => {
    const rowA = makeBookRow("a");
    const rowB = makeBookRow("b");
    const rowC = makeBookRow("c");

    const results = fuseHybridResults({
      queryText: "query",
      semanticHits: [semanticHit(rowA, 0.9), semanticHit(rowB, 0.5)],
      lexicalHits: [lexicalHit(rowC, 8), lexicalHit(rowA, 7)],
    });

    expect(results.map((item) => item.row.id)).toEqual(["a", "c", "b"]);
    const byId = new Map(results.map((item) => [item.row.id, item]));

    expect(byId.get("a")).toMatchObject({
      similarity: 0.9,
      matchTypes: ["semantic", "lexical"],
      semanticRank: 1,
      lexicalRank: 2,
    });
    expect(byId.get("b")).toMatchObject({
      similarity: 0.5,
      matchTypes: ["semantic"],
      semanticRank: 2,
      lexicalRank: null,
    });
    expect(byId.get("c")).toMatchObject({
      similarity: null,
      matchTypes: ["lexical"],
      semanticRank: null,
      lexicalRank: 1,
    });
  });

  test("applies exact author boost to the lexical list before assigning fusion ranks", () => {
    const authorRow = makeBookRow("author-match", {
      authors: ["Ada Lovelace"],
    });
    const publisherRow = makeBookRow("publisher-match", {
      publisher: "Example Press",
    });
    const otherRow = makeBookRow("other");

    const results = fuseHybridResults({
      queryText: "Ada Lovelace",
      semanticHits: [],
      lexicalHits: [
        lexicalHit(otherRow, 10),
        lexicalHit(publisherRow, 8),
        lexicalHit(authorRow, 5),
      ],
    });

    expect(results.map((item) => item.row.id)).toEqual([
      "author-match",
      "other",
      "publisher-match",
    ]);
    expect(results[0]!.lexicalRank).toBe(1);
    expect(results[0]!.matchTypes).toEqual(["lexical"]);
    expect(results[0]!.similarity).toBeNull();
  });

  test("uses rating and ratings count only to break exact fused-score ties", () => {
    const lowRated = makeBookRow("low-rated", {
      rating: 3.0,
      ratingsCount: 500,
    });
    const highRated = makeBookRow("high-rated", {
      rating: 4.8,
      ratingsCount: 5,
    });

    const results = fuseHybridResults({
      queryText: "query",
      semanticHits: [semanticHit(lowRated, 0.9)],
      lexicalHits: [lexicalHit(highRated, 10)],
    });

    expect(results.map((item) => item.row.id)).toEqual([
      "high-rated",
      "low-rated",
    ]);
    expect(results[0]!.fusedScore).toBeCloseTo(results[1]!.fusedScore, 12);
  });

  test("breaks remaining fused-score ties by ratings count", () => {
    const fewerRatings = makeBookRow("fewer", {
      rating: 4.0,
      ratingsCount: 20,
    });
    const moreRatings = makeBookRow("more", {
      rating: 4.0,
      ratingsCount: 200,
    });

    const results = fuseHybridResults({
      queryText: "query",
      semanticHits: [semanticHit(fewerRatings, 0.9)],
      lexicalHits: [lexicalHit(moreRatings, 10)],
    });

    expect(results.map((item) => item.row.id)).toEqual(["more", "fewer"]);
  });

  test("places unrated works after rated works when fused scores tie", () => {
    const unrated = makeBookRow("unrated", {
      rating: undefined,
      ratingsCount: 999,
    });
    const rated = makeBookRow("rated", {
      rating: 3.2,
      ratingsCount: 1,
    });

    const results = fuseHybridResults({
      queryText: "query",
      semanticHits: [semanticHit(unrated, 0.9)],
      lexicalHits: [lexicalHit(rated, 10)],
    });

    expect(results.map((item) => item.row.id)).toEqual(["rated", "unrated"]);
  });

  test("never lets rating override a higher fused relevance score", () => {
    const higherRelevanceLowRating = makeBookRow("relevant", {
      rating: 2.0,
      ratingsCount: 2,
    });
    const lowerRelevanceHighRating = makeBookRow("popular", {
      rating: 5.0,
      ratingsCount: 10000,
    });

    const results = fuseHybridResults({
      queryText: "query",
      semanticHits: [
        semanticHit(higherRelevanceLowRating, 0.95),
        semanticHit(lowerRelevanceHighRating, 0.4),
      ],
      lexicalHits: [],
    });

    expect(results.map((item) => item.row.id)).toEqual([
      "relevant",
      "popular",
    ]);
  });

  test("caps fused results at 50 by default and supports a smaller limit", () => {
    const rows = Array.from({ length: 55 }, (_, index) =>
      makeBookRow(`row-${String(index).padStart(2, "0")}`)
    );
    const semanticHits = rows.map((row, index) =>
      semanticHit(row, 1 - index / 100)
    );

    const defaultResults = fuseHybridResults({
      queryText: "query",
      semanticHits,
      lexicalHits: [],
    });
    expect(HYBRID_RESULT_LIMIT).toBe(50);
    expect(defaultResults).toHaveLength(50);

    const limited = fuseHybridResults({
      queryText: "query",
      semanticHits,
      lexicalHits: [],
      limit: 5,
    });
    expect(limited).toHaveLength(5);
    expect(limited.every((item) => item.similarity !== null)).toBe(true);
  });
});

describe("retrieveHybrid", () => {
  test("retrieves 50 candidates from each retriever by default", async () => {
    const rows = Array.from({ length: 60 }, (_, index) =>
      makeBookRow(`row-${String(index).padStart(2, "0")}`)
    );
    const semanticHits = rows.map((row, index) =>
      semanticHit(row, 1 - index / 100)
    );
    const lexicalHits = rows
      .slice()
      .reverse()
      .map((row) => lexicalHit(row, 1));

    const repository: HybridSearchRepository = {
      async vectorSearch(_vector, options = {}) {
        return semanticHits.slice(0, options.limit ?? semanticHits.length);
      },
      async fullTextSearch(_query, options = {}) {
        return lexicalHits.slice(0, options.limit ?? lexicalHits.length);
      },
    };

    expect(RETRIEVAL_DEPTH).toBe(50);

    const vectorCandidates = await retrieveVectorCandidates([1, 0], {
      repository,
      where: "array_has(categories, 'technology')",
    });
    expect(vectorCandidates).toHaveLength(50);

    const lexicalCandidates = await retrieveLexicalCandidates("query", {
      repository,
      where: "array_has(categories, 'technology')",
    });
    expect(lexicalCandidates).toHaveLength(50);

    const results = await retrieveHybrid({
      repository,
      queryText: "query",
      queryVector: [1, 0],
      where: "array_has(categories, 'technology')",
    });
    expect(results).toHaveLength(50);
  });

  test("runs vector and BM25 retrieval against a real LanceDB repository with filters", async () => {
    const dir = await mkdtemp(join(tmpdir(), "semantic-books-hybrid-"));
    const repository = await BookRepository.open({
      dbPath: dir,
      dimensions: 2,
    });

    try {
      await repository.upsert([
        createBookRowForIntegration(
          makeBookRow("software", {
            title: "Reliable Software",
            description: "software engineering with automated tests",
            categories: ["technology"],
          }),
          [1, 0]
        ),
        createBookRowForIntegration(
          makeBookRow("garden", {
            title: "Garden Guide",
            description: "growing tomatoes in soil",
            authors: ["Alan Turing"],
            categories: ["self-improvement"],
          }),
          [0.8, 0.6]
        ),
        createBookRowForIntegration(
          makeBookRow("legacy", {
            title: "Legacy Software Migration",
            description: "legacy software migration",
            authors: ["Barbara Liskov"],
            categories: ["technology"],
          }),
          [0, 1]
        ),
      ]);

      const results = await retrieveHybrid({
        repository,
        queryText: "software",
        queryVector: [1, 0],
      });

      expect(results.map((item) => item.row.id)).toEqual([
        "software",
        "legacy",
        "garden",
      ]);

      const byId = new Map(results.map((item) => [item.row.id, item]));
      expect(byId.get("software")).toMatchObject({
        matchTypes: ["semantic", "lexical"],
        similarity: 1,
      });
      expect(byId.get("legacy")).toMatchObject({
        matchTypes: ["semantic", "lexical"],
        similarity: 0,
      });
      expect(byId.get("garden")).toMatchObject({
        matchTypes: ["semantic"],
      });
      expect(byId.get("garden")!.similarity).toBeCloseTo(0.8, 4);

      const filtered = await retrieveHybrid({
        repository,
        queryText: "software",
        queryVector: [1, 0],
        where: "array_has(categories, 'technology')",
      });
      expect(filtered.map((item) => item.row.id)).toEqual([
        "software",
        "legacy",
      ]);
      expect(filtered.every((item) => item.similarity !== null)).toBe(true);
    } finally {
      repository.close();
      await rm(dir, { recursive: true, force: true });
    }
  });

  test("expands the lexical query with high-signal fields from top semantic hits when enabled", async () => {
    const semanticRow = makeBookRow("semantic", {
      title: "Reliable Software",
      authors: ["Ada Lovelace"],
      description:
        "A practical guide to software testing, maintainability, and release engineering.",
      categories: ["technology"],
      subjects: ["Software Engineering", "Testing"],
      keywords: ["release engineering"],
    });
    let capturedQuery = "";
    const repository: HybridSearchRepository = {
      async vectorSearch() {
        return [semanticHit(semanticRow, 0.92)];
      },
      async fullTextSearch(query) {
        capturedQuery = query;
        return [];
      },
    };

    await retrieveHybrid({
      repository,
      queryText: "reliable software",
      queryVector: [1, 0],
      expandLexicalQuery: true,
    });

    expect(capturedQuery).toContain("reliable software");
    expect(capturedQuery).toContain("Software Engineering");
    expect(capturedQuery).toContain("release engineering");
    expect(capturedQuery).toContain("practical guide software testing");
  });
});

function createBookRowForIntegration(
  baseRow: BookRow,
  embedding: number[]
): BookRow {
  return {
    ...baseRow,
    embedding: [...embedding],
  };
}
