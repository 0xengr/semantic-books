import { describe, expect, test } from "bun:test";
import { FixedSizeList, Float32 } from "apache-arrow";
import type { Work } from "@semantic-books/schemas";
import {
  BOOKS_FTS_FIELDS,
  DEFAULT_EMBEDDING_DIMENSIONS,
  buildBookSearchText,
  bookRowToWork,
  createBookRow,
  createBooksArrowSchema,
  type BookRow,
} from "./schema";

function makeWork(overrides: Partial<Work> = {}): Work {
  return {
    id: "ol-OL1W",
    title: "Reliable Software",
    subtitle: "A Practical Guide",
    authors: ["Ada Lovelace"],
    description: "A practical guide to reliable software engineering.",
    categories: ["Technology"],
    subjects: ["Software Engineering", "Testing"],
    keywords: ["craftsmanship"],
    publisher: "Example Press",
    publishedDate: "2020-01-01",
    publishedYear: 2020,
    isbn10: ["0306406152"],
    isbn13: ["9780306406157"],
    language: "en",
    coverUrl: "https://example.test/cover.jpg",
    rating: 4.2,
    ratingsCount: 42,
    editions: [
      {
        editionId: "ed-1",
        title: "Reliable Software, First Edition",
        isbn10: ["0306406152"],
        isbn13: ["9780306406157"],
        publisher: "Example Press",
        publishedDate: "2020-01-01",
        coverUrl: "https://example.test/cover.jpg",
        source: "open_library",
        sourceUrl: "https://openlibrary.org/books/OL1M",
      },
    ],
    identifiers: {
      openLibraryWorkId: "OL1W",
      googleBooksId: "gb-1",
    },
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

function makeRow(overrides: Partial<BookRow> = {}): BookRow {
  const work = makeWork();
  return {
    ...createBookRow({
      work,
      normalizedTitle: "reliable software",
      embedding: [1, 0, 0, 0],
      embeddingMetadata: {
        embeddingModel: "qwen3-embedding-8b",
        embeddingDimension: 4,
        embeddingInputVersion: "doc-v1",
        embeddingQueryVersion: "query-v1",
        embeddingInputHash: "hash-a",
        embeddedAt: "2026-01-03T00:00:00.000Z",
      },
    }),
    ...overrides,
  };
}

describe("books Arrow schema", () => {
  test("uses a fixed 4096-dimension float32 embedding vector by default", () => {
    expect(DEFAULT_EMBEDDING_DIMENSIONS).toBe(4096);
    const schema = createBooksArrowSchema();
    const field = schema.fields.find((candidate) => candidate.name === "embedding");
    expect(field).toBeDefined();
    expect(field!.nullable).toBe(false);
    expect(field!.type).toBeInstanceOf(FixedSizeList);
    const type = field!.type as FixedSizeList;
    expect(type.listSize).toBe(4096);
    expect(type.children[0]?.type).toBeInstanceOf(Float32);
  });

  test("stores work metadata, JSON columns, and embedding metadata fields", () => {
    const schema = createBooksArrowSchema();
    const names = schema.fields.map((field) => field.name);
    for (const required of [
      "id",
      "title",
      "normalizedTitle",
      "authors",
      "description",
      "categories",
      "subjects",
      "keywords",
      "publisher",
      "publishedDate",
      "publishedYear",
      "isbn10",
      "isbn13",
      "language",
      "coverUrl",
      "rating",
      "ratingsCount",
      "editionsJson",
      "identifiersJson",
      "provenanceJson",
      "source",
      "sourceUrl",
      "license",
      "attribution",
      "createdAt",
      "updatedAt",
      "embeddingModel",
      "embeddingDimension",
      "embeddingInputVersion",
      "embeddingQueryVersion",
      "embeddingInputHash",
      "embeddedAt",
      "embedding",
      "searchText",
    ]) {
      expect(names, required).toContain(required);
    }

    for (const jsonColumn of ["editionsJson", "identifiersJson", "provenanceJson"]) {
      const field = schema.fields.find((candidate) => candidate.name === jsonColumn);
      expect(field?.metadata.get("ARROW:extension:name")).toBe("arrow.json");
    }
  });
});

describe("book row conversion", () => {
  test("maps a Work and embedding metadata into a flat LanceDB row", () => {
    const work = makeWork();
    const row = createBookRow({
      work,
      normalizedTitle: "reliable software",
      embedding: [0.6, 0.8],
      embeddingMetadata: {
        embeddingModel: "qwen3-embedding-8b",
        embeddingDimension: 2,
        embeddingInputVersion: "doc-v1",
        embeddingQueryVersion: "query-v1",
        embeddingInputHash: "hash-a",
        embeddedAt: "2026-01-03T00:00:00.000Z",
      },
    });

    expect(row.id).toBe("ol-OL1W");
    expect(row.title).toBe("Reliable Software");
    expect(row.normalizedTitle).toBe("reliable software");
    expect(row.subtitle).toBe("A Practical Guide");
    expect(row.authors).toEqual(["Ada Lovelace"]);
    expect(row.categories).toEqual(["Technology"]);
    expect(row.publishedYear).toBe(2020);
    expect(row.rating).toBe(4.2);
    expect(row.ratingsCount).toBe(42);
    expect(JSON.parse(row.editionsJson)).toEqual(work.editions);
    expect(JSON.parse(row.provenanceJson)).toEqual(work.provenance);
    expect(JSON.parse(row.identifiersJson)).toEqual(work.identifiers);
    expect(row.embedding).toEqual([0.6, 0.8]);
    expect(row.embeddingModel).toBe("qwen3-embedding-8b");
    expect(row.embeddingDimension).toBe(2);
    expect(row.embeddingInputVersion).toBe("doc-v1");
    expect(row.embeddingQueryVersion).toBe("query-v1");
    expect(row.embeddingInputHash).toBe("hash-a");
    expect(row.embeddedAt).toBe("2026-01-03T00:00:00.000Z");
  });

  test("uses null for absent optional fields", () => {
    const work = makeWork({
      subtitle: undefined,
      publisher: undefined,
      publishedDate: undefined,
      publishedYear: undefined,
      coverUrl: undefined,
      rating: undefined,
      ratingsCount: undefined,
      sourceUrl: undefined,
      license: undefined,
      attribution: undefined,
    });
    const row = createBookRow({
      work,
      normalizedTitle: "reliable software",
      embedding: [1, 0],
      embeddingMetadata: {
        embeddingModel: "qwen3-embedding-8b",
        embeddingDimension: 2,
        embeddingInputVersion: "doc-v1",
        embeddingQueryVersion: "query-v1",
        embeddingInputHash: "hash-a",
        embeddedAt: "2026-01-03T00:00:00.000Z",
      },
    });

    expect(row.subtitle).toBeNull();
    expect(row.publisher).toBeNull();
    expect(row.publishedDate).toBeNull();
    expect(row.publishedYear).toBeNull();
    expect(row.coverUrl).toBeNull();
    expect(row.rating).toBeNull();
    expect(row.ratingsCount).toBeNull();
    expect(row.sourceUrl).toBeNull();
    expect(row.license).toBeNull();
    expect(row.attribution).toBeNull();
  });

  test("rejects an embedding whose length does not match its metadata dimension", () => {
    expect(() =>
      createBookRow({
        work: makeWork(),
        normalizedTitle: "reliable software",
        embedding: [1, 0, 0],
        embeddingMetadata: {
          embeddingModel: "qwen3-embedding-8b",
          embeddingDimension: 2,
          embeddingInputVersion: "doc-v1",
          embeddingQueryVersion: "query-v1",
          embeddingInputHash: "hash-a",
          embeddedAt: "2026-01-03T00:00:00.000Z",
        },
      })
    ).toThrow("Embedding length 3 does not match embeddingDimension 2");
  });

  test("round-trips a Work from a stored row", () => {
    const work = makeWork();
    const row = makeRow();

    expect(bookRowToWork(row)).toEqual(work);
  });

  test("reconstructs Works with missing optional fields", () => {
    const work = makeWork({
      subtitle: undefined,
      publisher: undefined,
      publishedDate: undefined,
      publishedYear: undefined,
      coverUrl: undefined,
      rating: undefined,
      ratingsCount: undefined,
      sourceUrl: undefined,
      license: undefined,
      attribution: undefined,
    });
    const row = createBookRow({
      work,
      normalizedTitle: "reliable software",
      embedding: [1, 0, 0, 0],
      embeddingMetadata: {
        embeddingModel: "qwen3-embedding-8b",
        embeddingDimension: 4,
        embeddingInputVersion: "doc-v1",
        embeddingQueryVersion: "query-v1",
        embeddingInputHash: "hash-a",
        embeddedAt: "2026-01-03T00:00:00.000Z",
      },
    });

    const reconstructed = bookRowToWork(row);
    expect(reconstructed).toEqual(work);
    expect("subtitle" in reconstructed).toBe(false);
    expect("rating" in reconstructed).toBe(false);
  });
});

describe("book search text", () => {
  test("covers only the approved FTS fields", () => {
    expect([...BOOKS_FTS_FIELDS]).toEqual([
      "title",
      "authors",
      "publisher",
      "description",
      "subjects",
      "categories",
    ]);
    const text = buildBookSearchText({
      title: "Reliable Software",
      subtitle: "Unapproved Subtitle",
      authors: ["Ada Lovelace", "Grace Hopper"],
      publisher: "Example Press",
      description: "A practical guide to reliable software.",
      subjects: ["Testing", "Engineering"],
      categories: ["Technology"],
      keywords: ["unapprovedkeyword"],
      rating: 4.9,
      isbn13: ["9780000000002"],
      coverUrl: "https://example.test/unapproved.jpg",
      publishedDate: "2020-01-01",
    });

    expect(text).toContain("Reliable Software");
    expect(text).toContain("Ada Lovelace");
    expect(text).toContain("Grace Hopper");
    expect(text).toContain("Example Press");
    expect(text).toContain("A practical guide to reliable software.");
    expect(text).toContain("Testing");
    expect(text).toContain("Engineering");
    expect(text).toContain("Technology");
    expect(text).not.toContain("Unapproved Subtitle");
    expect(text).not.toContain("unapprovedkeyword");
    expect(text).not.toContain("4.9");
    expect(text).not.toContain("9780000000002");
    expect(text).not.toContain("unapproved.jpg");
    expect(text).not.toContain("2020-01-01");
  });

  test("omits missing fields from the combined search text", () => {
    const text = buildBookSearchText({
      title: "Minimal Book",
      authors: ["Solo Author"],
      description: "Description.",
      subjects: [],
      categories: ["Fiction"],
    });

    expect(text.split("\n")).toEqual([
      "Minimal Book",
      "Solo Author",
      "Description.",
      "Fiction",
    ]);
  });
});
