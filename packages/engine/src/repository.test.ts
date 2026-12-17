import { describe, expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import * as lancedb from "@lancedb/lancedb";
import { FixedSizeList, Float32 } from "apache-arrow";
import type { Work } from "@semantic-books/schemas";
import { BookRepository } from "./repository";
import {
  BOOKS_FTS_COLUMN,
  BOOKS_FTS_FIELDS,
  BOOKS_TABLE_NAME,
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

function vector4096(components: number[]): number[] {
  const vector = new Array<number>(DEFAULT_EMBEDDING_DIMENSIONS).fill(0);
  components.forEach((value, index) => {
    vector[index] = value;
  });
  return vector;
}

function makeStoredRow(
  workOverrides: Partial<Work> = {},
  options: {
    normalizedTitle?: string;
    embedding?: number[];
    inputHash?: string;
  } = {}
): BookRow {
  const work = makeWork(workOverrides);
  return createBookRow({
    work,
    normalizedTitle: options.normalizedTitle ?? work.title.toLowerCase(),
    embedding: options.embedding ?? vector4096([1]),
    embeddingMetadata: {
      embeddingModel: "qwen3-embedding-8b",
      embeddingDimension: DEFAULT_EMBEDDING_DIMENSIONS,
      embeddingInputVersion: "doc-v1",
      embeddingQueryVersion: "query-v1",
      embeddingInputHash: options.inputHash ?? `hash-${work.id}`,
      embeddedAt: "2026-01-03T00:00:00.000Z",
    },
  });
}

async function withTempDir(
  run: (dir: string) => Promise<void>
): Promise<void> {
  const dir = await mkdtemp(join(tmpdir(), "semantic-books-engine-"));
  try {
    await run(dir);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

describe("BookRepository", () => {
  test("creates the books table with a fixed 4096-dim vector schema and FTS index", async () => {
    await withTempDir(async (dir) => {
      const repository = await BookRepository.open({ dbPath: dir });
      try {
        expect(repository.dimensions).toBe(4096);
        expect(await repository.countRows()).toBe(0);

        const db = await lancedb.connect(dir);
        const table = await db.openTable(BOOKS_TABLE_NAME);
        const schema = await table.schema();
        const embeddingField = schema.fields.find(
          (field) => field.name === "embedding"
        );
        expect(embeddingField).toBeDefined();
        const embeddingType = embeddingField!.type as FixedSizeList;
        expect(embeddingType.listSize).toBe(4096);
        const childType = embeddingType.children[0]?.type as {
          precision?: number;
        };
        expect(childType.precision).toBe(1);

        const indices = await table.listIndices();
        expect(
          indices.some(
            (index) =>
              index.indexType === "FTS" &&
              (index.columns ?? []).includes(BOOKS_FTS_COLUMN)
          )
        ).toBe(true);
        db.close();
      } finally {
        repository.close();
      }
    });
  });

  test("persists rows and reopens them with metadata, JSON columns, and vectors", async () => {
    await withTempDir(async (dir) => {
      const work = makeWork();
      const row = makeStoredRow({}, { embedding: vector4096([1]) });
      const first = await BookRepository.open({ dbPath: dir });
      try {
        await first.upsert([row]);
      } finally {
        first.close();
      }

      const reopened = await BookRepository.open({ dbPath: dir });
      try {
        expect(await reopened.countRows()).toBe(1);
        const stored = await reopened.getById(work.id);
        expect(stored).not.toBeNull();
        expect(stored!.title).toBe("Reliable Software");
        expect(stored!.normalizedTitle).toBe("reliable software");
        expect(stored!.embedding).toHaveLength(4096);
        expect(stored!.embedding[0]).toBe(1);
        expect(stored!.embeddingModel).toBe("qwen3-embedding-8b");
        expect(stored!.embeddingDimension).toBe(4096);
        expect(stored!.embeddingInputVersion).toBe("doc-v1");
        expect(stored!.embeddingQueryVersion).toBe("query-v1");
        expect(stored!.embeddingInputHash).toBe(`hash-${work.id}`);
        expect(stored!.embeddedAt).toBe("2026-01-03T00:00:00.000Z");
        expect(JSON.parse(stored!.editionsJson)).toEqual(work.editions);
        expect(JSON.parse(stored!.provenanceJson)).toEqual(work.provenance);
        expect(JSON.parse(stored!.identifiersJson)).toEqual(work.identifiers);
        expect(bookRowToWork(stored!)).toEqual(work);
      } finally {
        reopened.close();
      }
    });
  });

  test("upserts by id without duplicating rows", async () => {
    await withTempDir(async (dir) => {
      const repository = await BookRepository.open({ dbPath: dir });
      try {
        const row = makeStoredRow();
        await repository.upsert([row]);
        const updated = makeStoredRow(
          { title: "Reliable Software 2nd", updatedAt: "2026-01-04T00:00:00.000Z" },
          {
            normalizedTitle: "reliable software 2nd",
            inputHash: "hash-updated",
          }
        );
        const other = makeStoredRow({
          id: "ol-OL2W",
          title: "Programming Craft",
        });
        await repository.upsert([updated, other]);

        expect(await repository.countRows()).toBe(2);
        const stored = await repository.getById("ol-OL1W");
        expect(stored?.title).toBe("Reliable Software 2nd");
        expect(stored?.normalizedTitle).toBe("reliable software 2nd");
        expect(stored?.embeddingInputHash).toBe("hash-updated");
        expect(stored?.updatedAt).toBe("2026-01-04T00:00:00.000Z");
        expect(await repository.getById("ol-OL2W")).not.toBeNull();
      } finally {
        repository.close();
      }
    });
  });

  test("finds works by id, normalized title, and ISBN with safe SQL quoting", async () => {
    await withTempDir(async (dir) => {
      const repository = await BookRepository.open({ dbPath: dir });
      try {
        const rowA = makeStoredRow();
        const rowB = makeStoredRow({
          id: "ol-OL2W",
          title: "Another Book",
          isbn10: ["0140449132"],
          isbn13: ["9780140449136"],
        });
        const rowQuoted = makeStoredRow(
          {
            id: "ol-OBRIEN",
            title: "O'Brien's Guide",
            isbn10: [],
            isbn13: [],
          },
          { normalizedTitle: "o'brien's guide" }
        );
        await repository.upsert([rowA, rowB, rowQuoted]);

        expect((await repository.getById("ol-OL1W"))?.title).toBe(
          "Reliable Software"
        );
        expect(await repository.getById("ol-missing")).toBeNull();
        expect(
          (await repository.findByNormalizedTitle("reliable software")).map(
            (row) => row.id
          )
        ).toEqual(["ol-OL1W"]);
        expect(await repository.findByNormalizedTitle("reliable")).toEqual([]);
        expect(
          (
            await repository.findByNormalizedTitle("o'brien's guide")
          ).map((row) => row.id)
        ).toEqual(["ol-OBRIEN"]);

        expect(
          (await repository.findByIsbn("9780306406157")).map((row) => row.id)
        ).toEqual(["ol-OL1W"]);
        expect(
          (await repository.findByIsbn("0306406152")).map((row) => row.id)
        ).toEqual(["ol-OL1W"]);
        expect(await repository.findByIsbn("9780000000002")).toEqual([]);
      } finally {
        repository.close();
      }
    });
  });

  test("runs cosine vector search with similarity semantics and where filters", async () => {
    await withTempDir(async (dir) => {
      const repository = await BookRepository.open({ dbPath: dir });
      try {
        await repository.upsert([
          makeStoredRow(
            {
              id: "ol-exact",
              title: "Reliable Software",
              categories: ["Technology"],
            },
            { embedding: vector4096([1, 0, 0]) }
          ),
          makeStoredRow(
            {
              id: "ol-close",
              title: "Programming Craft",
              categories: ["Technology"],
            },
            { embedding: vector4096([0.8, 0.6, 0]) }
          ),
          makeStoredRow(
            {
              id: "ol-orthogonal",
              title: "Garden Guide",
              categories: ["Lifestyle"],
            },
            { embedding: vector4096([0, 1, 0]) }
          ),
          makeStoredRow(
            {
              id: "ol-opposite",
              title: "Reverse Direction",
              categories: ["Technology"],
            },
            { embedding: vector4096([-1, 0, 0]) }
          ),
        ]);

        const hits = await repository.vectorSearch(vector4096([1, 0, 0]), {
          limit: 10,
        });
        expect(hits.map((hit) => hit.row.id)).toEqual([
          "ol-exact",
          "ol-close",
          "ol-orthogonal",
          "ol-opposite",
        ]);
        expect(hits[0]!.similarity).toBeCloseTo(1, 4);
        expect(hits[1]!.similarity).toBeCloseTo(0.8, 4);
        expect(hits[2]!.similarity).toBeCloseTo(0, 4);
        expect(hits[3]!.similarity).toBeCloseTo(-1, 4);

        const filtered = await repository.vectorSearch(vector4096([1, 0, 0]), {
          limit: 10,
          where: "array_has(categories, 'Technology')",
        });
        expect(filtered.map((hit) => hit.row.id)).toEqual([
          "ol-exact",
          "ol-close",
          "ol-opposite",
        ]);
        expect(
          filtered.every((hit) => hit.row.categories.includes("Technology"))
        ).toBe(true);

        const limited = await repository.vectorSearch(vector4096([1, 0, 0]), {
          limit: 2,
        });
        expect(limited).toHaveLength(2);
      } finally {
        repository.close();
      }
    });
  });

  test("runs BM25 full-text search with scores and where filters", async () => {
    await withTempDir(async (dir) => {
      const repository = await BookRepository.open({ dbPath: dir });
      try {
        await repository.upsert([
          makeStoredRow({
            id: "ol-software",
            title: "Reliable Software",
            description: "software engineering with automated tests",
            categories: ["Technology"],
            publishedYear: 2020,
          }),
          makeStoredRow({
            id: "ol-garden",
            title: "Garden Guide",
            description: "growing tomatoes in soil",
            authors: ["Alan Turing"],
            subjects: [],
            categories: ["Lifestyle"],
            publishedYear: 2015,
          }),
          makeStoredRow({
            id: "ol-legacy",
            title: "Legacy Software Migration",
            description: "software legacy migration",
            categories: ["Technology"],
            publishedYear: 2012,
          }),
        ]);

        const hits = await repository.fullTextSearch("software", {
          limit: 10,
        });
        expect(hits.map((hit) => hit.row.id).sort()).toEqual([
          "ol-legacy",
          "ol-software",
        ]);
        expect(hits.every((hit) => typeof hit.score === "number")).toBe(true);

        const filtered = await repository.fullTextSearch("software", {
          limit: 10,
          where: "publishedYear >= 2018",
        });
        expect(filtered.map((hit) => hit.row.id)).toEqual(["ol-software"]);

        const limited = await repository.fullTextSearch("software", {
          limit: 1,
        });
        expect(limited).toHaveLength(1);
      } finally {
        repository.close();
      }
    });
  });

  test("FTS covers title, authors, publisher, description, subjects, and categories", async () => {
    await withTempDir(async (dir) => {
      const repository = await BookRepository.open({ dbPath: dir });
      try {
        await repository.upsert([
          makeStoredRow({
            id: "ol-indexed",
            title: "Quantum Mechanics Primer",
            authors: ["Ada Lovelace"],
            publisher: "Example Press",
            description: "A practical guide to reliable software engineering",
            subjects: ["Testing"],
            categories: ["Technology"],
          }),
        ]);

        for (const query of [
          "quantum",
          "lovelace",
          "example",
          "reliable",
          "testing",
          "technology",
        ]) {
          const hits = await repository.fullTextSearch(query, { limit: 5 });
          expect(hits.map((hit) => hit.row.id), query).toEqual(["ol-indexed"]);
        }
      } finally {
        repository.close();
      }
    });
  });

  test("supports filter-ready structured queries with limit and offset", async () => {
    await withTempDir(async (dir) => {
      const repository = await BookRepository.open({ dbPath: dir });
      try {
        await repository.upsert([
          makeStoredRow({
            id: "ol-tech-2020",
            title: "Technology 2020",
            categories: ["Technology"],
            publishedYear: 2020,
          }),
          makeStoredRow({
            id: "ol-tech-2012",
            title: "Technology 2012",
            categories: ["Technology"],
            publishedYear: 2012,
          }),
          makeStoredRow({
            id: "ol-lifestyle",
            title: "Lifestyle 2019",
            categories: ["Lifestyle"],
            publishedYear: 2019,
          }),
        ]);

        const filtered = await repository.query({
          where: "array_has(categories, 'Technology') AND publishedYear >= 2015",
          limit: 10,
        });
        expect(filtered.map((row) => row.id)).toEqual(["ol-tech-2020"]);

        const all = await repository.query();
        expect(all).toHaveLength(3);
        const page = await repository.query({ limit: 2, offset: 1 });
        expect(page).toHaveLength(2);
      } finally {
        repository.close();
      }
    });
  });

  test("opens existing tables, deletes rows by id, and refreshes the FTS index", async () => {
    await withTempDir(async (dir) => {
      expect(await BookRepository.openExisting({ dbPath: dir })).toBeNull();

      const repository = await BookRepository.open({ dbPath: dir });
      try {
        await repository.upsert([
          makeStoredRow({ id: "ol-1", title: "Software One" }),
          makeStoredRow({ id: "ol-2", title: "Software Two" }),
        ]);
        await repository.refreshFtsIndex();

        const db = await lancedb.connect(dir);
        const table = await db.openTable(BOOKS_TABLE_NAME);
        const indices = await table.listIndices();
        const ftsIndex = indices.find(
          (index) => index.indexType === "FTS" && index.name === "searchText_idx"
        );
        expect(ftsIndex?.numIndexedRows).toBe(2);
        expect(ftsIndex?.numUnindexedRows).toBe(0);
        db.close();

        const existing = await BookRepository.openExisting({ dbPath: dir });
        expect(existing).not.toBeNull();
        expect(await existing!.countRows()).toBe(2);
        existing!.close();

        await repository.deleteByIds(["ol-1"]);
        expect(await repository.countRows()).toBe(1);
        expect(await repository.getById("ol-1")).toBeNull();
        expect(await repository.getById("ol-2")).not.toBeNull();
        await repository.deleteByIds([]);
        expect(await repository.countRows()).toBe(1);
      } finally {
        repository.close();
      }
    });
  });

  test("rejects vectors whose dimensions do not match the table schema", async () => {
    await withTempDir(async (dir) => {
      const repository = await BookRepository.open({ dbPath: dir });
      try {
        await expect(
          repository.vectorSearch([1, 0, 0], { limit: 1 })
        ).rejects.toThrow("Vector length 3 does not match embedding dimensions 4096");
      } finally {
        repository.close();
      }
    });
  });
});
