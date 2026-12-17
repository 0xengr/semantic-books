import { describe, expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import * as lancedb from "@lancedb/lancedb";
import {
  computeEmbeddingInputHash,
  renderDocument,
  type EmbeddingProvider,
} from "@semantic-books/embeddings";
import type { Work } from "@semantic-books/schemas";
import { buildIndex, normalizeTitleForIndex } from "./build-index";
import { BookRepository } from "./repository";
import { BOOKS_TABLE_NAME, bookRowToWork } from "./schema";

interface ProviderCall {
  texts: string[];
  templateVersion: string;
}

function makeFakeProvider(
  options: {
    modelId?: string;
    dimensions?: number;
    vector?: number[];
    failOnCall?: number;
  } = {}
): {
  provider: EmbeddingProvider;
  calls: ProviderCall[];
} {
  const modelId = options.modelId ?? "fake-embedding-8b";
  const dimensions = options.dimensions ?? 4;
  const vector = options.vector ?? [3, 4, 0, 0];
  const calls: ProviderCall[] = [];
  let callIndex = 0;

  const provider: EmbeddingProvider = {
    modelId,
    dimensions,
    async embedDocuments(texts: string[], templateVersion: string) {
      callIndex += 1;
      calls.push({ texts: [...texts], templateVersion });
      if (options.failOnCall === callIndex) {
        throw new Error("simulated provider failure");
      }
      return texts.map(() => ({
        embedding: [...vector],
        modelId,
        dimensions,
        templateVersion,
      }));
    },
    async embedQuery(text: string, templateVersion: string) {
      callIndex += 1;
      calls.push({ texts: [text], templateVersion });
      return {
        embedding: [...vector],
        modelId,
        dimensions,
        templateVersion,
      };
    },
  };

  return { provider, calls };
}

function makeWork(overrides: Partial<Work> = {}): Work {
  return {
    id: "work-1",
    title: "Reliable Software",
    authors: ["Ada Lovelace"],
    description: "A practical guide to reliable software engineering.",
    categories: ["Technology"],
    subjects: ["Software Engineering"],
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
        isbn10: ["0306406152"],
        isbn13: ["9780306406157"],
        source: "open_library",
      },
    ],
    identifiers: { openLibraryWorkId: "OL1W" },
    provenance: [
      {
        source: "open_library",
        sourceId: "OL1W",
        fields: ["title", "authors"],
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

function makeThreeWorks(): Work[] {
  return [
    makeWork({ id: "work-1", title: "Reliable Software" }),
    makeWork({
      id: "work-2",
      title: "Garden Guide",
      authors: ["Alan Turing"],
      description: "Growing tomatoes in soil.",
      categories: ["Lifestyle"],
      subjects: [],
    }),
    makeWork({
      id: "work-3",
      title: "Legacy Software Migration",
      description: "Software legacy migration strategies.",
    }),
  ];
}

async function withTempDir(
  run: (dir: string) => Promise<void>
): Promise<void> {
  const dir = await mkdtemp(join(tmpdir(), "semantic-books-build-index-"));
  try {
    await run(dir);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

describe("normalizeTitleForIndex", () => {
  test("normalizes case, punctuation, diacritics, and whitespace", () => {
    expect(normalizeTitleForIndex("  The   Hobbit! ")).toBe("the hobbit");
    expect(normalizeTitleForIndex("Café au Lait")).toBe("cafe au lait");
  });
});

describe("buildIndex", () => {
  test("embeds works in batches, normalizes vectors, writes metadata, and refreshes FTS", async () => {
    await withTempDir(async (dir) => {
      const works = makeThreeWorks();
      const { provider, calls } = makeFakeProvider({
        vector: [3, 4, 0, 0],
      });
      const fixedNow = new Date("2026-02-01T00:00:00.000Z");

      const result = await buildIndex({
        dbPath: dir,
        works,
        provider,
        batchSize: 2,
        now: () => fixedNow,
      });

      expect(result).toEqual({
        totalWorks: 3,
        embedded: 3,
        skipped: 0,
        metadataUpdated: 0,
        rowsWritten: 3,
        deletedRows: 0,
        modelId: "fake-embedding-8b",
        dimensions: 4,
        documentTemplateVersion: "doc-v1",
        queryTemplateVersion: "query-v1",
      });
      expect(calls.map((call) => call.texts.length)).toEqual([2, 1]);
      expect(calls.every((call) => call.templateVersion === "doc-v1")).toBe(
        true
      );

      const repository = await BookRepository.openExisting({ dbPath: dir });
      expect(repository).not.toBeNull();
      try {
        expect(await repository!.countRows()).toBe(3);
        const row = await repository!.getById("work-1");
        expect(row).not.toBeNull();
        expect(row!.title).toBe("Reliable Software");
        expect(row!.normalizedTitle).toBe("reliable software");
        expect(row!.embedding[0]).toBeCloseTo(0.6, 5);
        expect(row!.embedding[1]).toBeCloseTo(0.8, 5);
        const norm = Math.sqrt(
          row!.embedding.reduce((sum, value) => sum + value * value, 0)
        );
        expect(norm).toBeCloseTo(1, 5);
        expect(row!.embeddingModel).toBe("fake-embedding-8b");
        expect(row!.embeddingDimension).toBe(4);
        expect(row!.embeddingInputVersion).toBe("doc-v1");
        expect(row!.embeddingQueryVersion).toBe("query-v1");
        expect(row!.embeddingInputHash).toBe(
          computeEmbeddingInputHash({
            modelId: "fake-embedding-8b",
            templateVersion: "doc-v1",
            renderedInput: renderDocument(works[0]!),
          })
        );
        expect(row!.embeddedAt).toBe("2026-02-01T00:00:00.000Z");
        expect(bookRowToWork(row!)).toEqual(works[0]!);

        const hits = await repository!.fullTextSearch("software", {
          limit: 5,
        });
        expect(hits.map((hit) => hit.row.id).sort()).toEqual([
          "work-1",
          "work-3",
        ]);
      } finally {
        repository!.close();
      }

      const db = await lancedb.connect(dir);
      const table = await db.openTable(BOOKS_TABLE_NAME);
      const indices = await table.listIndices();
      const ftsIndex = indices.find(
        (index) => index.indexType === "FTS" && index.name === "searchText_idx"
      );
      expect(ftsIndex?.numIndexedRows).toBe(3);
      expect(ftsIndex?.numUnindexedRows).toBe(0);
      db.close();
    });
  });

  test("re-running unchanged snapshot/model/templates makes no provider calls or writes", async () => {
    await withTempDir(async (dir) => {
      const works = makeThreeWorks();
      const { provider, calls } = makeFakeProvider();
      let clock = new Date("2026-02-01T00:00:00.000Z");
      const now = () => clock;

      await buildIndex({ dbPath: dir, works, provider, batchSize: 2, now });
      const callsAfterFirst = calls.length;
      const repositoryAfterFirst = await BookRepository.openExisting({
        dbPath: dir,
      });
      const firstRow = await repositoryAfterFirst!.getById("work-1");
      repositoryAfterFirst!.close();

      clock = new Date("2026-02-02T00:00:00.000Z");
      const result = await buildIndex({
        dbPath: dir,
        works,
        provider,
        batchSize: 2,
        now,
      });

      expect(result).toEqual({
        totalWorks: 3,
        embedded: 0,
        skipped: 3,
        metadataUpdated: 0,
        rowsWritten: 0,
        deletedRows: 0,
        modelId: "fake-embedding-8b",
        dimensions: 4,
        documentTemplateVersion: "doc-v1",
        queryTemplateVersion: "query-v1",
      });
      expect(calls).toHaveLength(callsAfterFirst);

      const repository = await BookRepository.openExisting({ dbPath: dir });
      const secondRow = await repository!.getById("work-1");
      expect(secondRow?.embeddedAt).toBe("2026-02-01T00:00:00.000Z");
      expect(secondRow?.embeddingInputHash).toBe(firstRow?.embeddingInputHash);
      expect(secondRow?.embedding).toEqual(firstRow?.embedding);
      repository!.close();
    });
  });

  test("changed work metadata re-embeds only affected works", async () => {
    await withTempDir(async (dir) => {
      const works = makeThreeWorks();
      const { provider, calls } = makeFakeProvider();
      let clock = new Date("2026-02-01T00:00:00.000Z");
      const now = () => clock;

      await buildIndex({ dbPath: dir, works, provider, batchSize: 2, now });
      const repositoryAfterFirst = await BookRepository.openExisting({
        dbPath: dir,
      });
      const oldW1 = await repositoryAfterFirst!.getById("work-1");
      const oldW2 = await repositoryAfterFirst!.getById("work-2");
      repositoryAfterFirst!.close();
      const callsAfterFirst = calls.length;

      const changedWorks = works.map((work) =>
        work.id === "work-2"
          ? {
              ...work,
              title: "Garden Guide Revised",
              description: "Revised gardening advice.",
            }
          : work
      );
      clock = new Date("2026-02-02T00:00:00.000Z");
      const result = await buildIndex({
        dbPath: dir,
        works: changedWorks,
        provider,
        batchSize: 2,
        now,
      });

      expect(result.embedded).toBe(1);
      expect(result.skipped).toBe(2);
      expect(result.metadataUpdated).toBe(0);
      expect(result.rowsWritten).toBe(1);
      const newCalls = calls.slice(callsAfterFirst);
      expect(newCalls).toHaveLength(1);
      expect(newCalls[0]?.texts).toEqual([renderDocument(changedWorks[1]!)]);

      const repository = await BookRepository.openExisting({ dbPath: dir });
      const newW1 = await repository!.getById("work-1");
      const newW2 = await repository!.getById("work-2");
      expect(newW1?.embeddedAt).toBe(oldW1?.embeddedAt);
      expect(newW1?.embeddingInputHash).toBe(oldW1?.embeddingInputHash);
      expect(newW2?.title).toBe("Garden Guide Revised");
      expect(newW2?.embeddedAt).toBe("2026-02-02T00:00:00.000Z");
      expect(newW2?.embeddingInputHash).not.toBe(oldW2?.embeddingInputHash);
      repository!.close();
    });
  });

  test("updates non-embedded metadata without calling the provider", async () => {
    await withTempDir(async (dir) => {
      const works = makeThreeWorks();
      const { provider, calls } = makeFakeProvider();
      let clock = new Date("2026-02-01T00:00:00.000Z");
      const now = () => clock;

      await buildIndex({ dbPath: dir, works, provider, now });
      const callsAfterFirst = calls.length;
      const repositoryBefore = await BookRepository.openExisting({
        dbPath: dir,
      });
      const rowBefore = await repositoryBefore!.getById("work-1");
      repositoryBefore!.close();

      const updatedWorks = works.map((work) =>
        work.id === "work-1" ? { ...work, rating: 4.9 } : work
      );
      clock = new Date("2026-02-02T00:00:00.000Z");
      const result = await buildIndex({
        dbPath: dir,
        works: updatedWorks,
        provider,
        now,
      });

      expect(result.embedded).toBe(0);
      expect(result.skipped).toBe(3);
      expect(result.metadataUpdated).toBe(1);
      expect(result.rowsWritten).toBe(1);
      expect(calls).toHaveLength(callsAfterFirst);

      const repository = await BookRepository.openExisting({ dbPath: dir });
      const rowAfter = await repository!.getById("work-1");
      expect(rowAfter?.rating).toBe(4.9);
      expect(rowAfter?.embeddedAt).toBe(rowBefore?.embeddedAt);
      expect(rowAfter?.embeddingInputHash).toBe(rowBefore?.embeddingInputHash);
      repository!.close();
    });
  });

  test("re-embeds all works when the document template version changes", async () => {
    await withTempDir(async (dir) => {
      const works = makeThreeWorks();
      const { provider, calls } = makeFakeProvider();
      let clock = new Date("2026-02-01T00:00:00.000Z");
      const now = () => clock;

      await buildIndex({ dbPath: dir, works, provider, now });
      const callsAfterFirst = calls.length;
      const repositoryBefore = await BookRepository.openExisting({
        dbPath: dir,
      });
      const rowBefore = await repositoryBefore!.getById("work-1");
      repositoryBefore!.close();

      clock = new Date("2026-02-02T00:00:00.000Z");
      const result = await buildIndex({
        dbPath: dir,
        works,
        provider,
        documentTemplateVersion: "doc-v2",
        now,
      });

      expect(result.embedded).toBe(3);
      expect(result.skipped).toBe(0);
      expect(result.rowsWritten).toBe(3);
      expect(result.documentTemplateVersion).toBe("doc-v2");
      expect(calls.slice(callsAfterFirst).every(
        (call) => call.templateVersion === "doc-v2"
      )).toBe(true);

      const repository = await BookRepository.openExisting({ dbPath: dir });
      const rowAfter = await repository!.getById("work-1");
      expect(rowAfter?.embeddingInputVersion).toBe("doc-v2");
      expect(rowAfter?.embeddingInputHash).not.toBe(rowBefore?.embeddingInputHash);
      expect(rowAfter?.embeddedAt).toBe("2026-02-02T00:00:00.000Z");
      repository!.close();
    });
  });

  test("updates query template metadata without re-embedding documents", async () => {
    await withTempDir(async (dir) => {
      const works = makeThreeWorks();
      const { provider, calls } = makeFakeProvider();
      await buildIndex({ dbPath: dir, works, provider });
      const callsAfterFirst = calls.length;
      const repositoryBefore = await BookRepository.openExisting({
        dbPath: dir,
      });
      const rowBefore = await repositoryBefore!.getById("work-1");
      repositoryBefore!.close();

      const result = await buildIndex({
        dbPath: dir,
        works,
        provider,
        queryTemplateVersion: "query-v2",
      });

      expect(result.embedded).toBe(0);
      expect(result.skipped).toBe(3);
      expect(result.metadataUpdated).toBe(3);
      expect(result.rowsWritten).toBe(3);
      expect(result.queryTemplateVersion).toBe("query-v2");
      expect(calls).toHaveLength(callsAfterFirst);

      const repository = await BookRepository.openExisting({ dbPath: dir });
      const rowAfter = await repository!.getById("work-1");
      expect(rowAfter?.embeddingQueryVersion).toBe("query-v2");
      expect(rowAfter?.embeddingInputHash).toBe(rowBefore?.embeddingInputHash);
      expect(rowAfter?.embeddedAt).toBe(rowBefore?.embeddedAt);
      repository!.close();
    });
  });

  test("re-embeds all works when the embedding model changes", async () => {
    await withTempDir(async (dir) => {
      const works = makeThreeWorks();
      const first = makeFakeProvider({ modelId: "fake-embedding-v1" });
      await buildIndex({ dbPath: dir, works, provider: first.provider });
      const repositoryBefore = await BookRepository.openExisting({
        dbPath: dir,
      });
      const rowBefore = await repositoryBefore!.getById("work-1");
      repositoryBefore!.close();

      const second = makeFakeProvider({ modelId: "fake-embedding-v2" });
      const result = await buildIndex({
        dbPath: dir,
        works,
        provider: second.provider,
      });

      expect(result.embedded).toBe(3);
      expect(result.rowsWritten).toBe(3);
      expect(second.calls.flatMap((call) => call.texts)).toHaveLength(3);

      const repository = await BookRepository.openExisting({ dbPath: dir });
      const rowAfter = await repository!.getById("work-1");
      expect(rowAfter?.embeddingModel).toBe("fake-embedding-v2");
      expect(rowAfter?.embeddingInputHash).not.toBe(rowBefore?.embeddingInputHash);
      repository!.close();
    });
  });

  test("aborts without creating a half-built index when the provider fails on a fresh database", async () => {
    await withTempDir(async (dir) => {
      const works = makeThreeWorks().slice(0, 2);
      const { provider } = makeFakeProvider({ failOnCall: 2 });

      await expect(
        buildIndex({ dbPath: dir, works, provider, batchSize: 1 })
      ).rejects.toThrow("simulated provider failure");
      expect(await BookRepository.openExisting({ dbPath: dir })).toBeNull();
    });
  });

  test("preserves an existing index when the provider fails", async () => {
    await withTempDir(async (dir) => {
      const works = makeThreeWorks().slice(0, 2);
      const good = makeFakeProvider();
      await buildIndex({ dbPath: dir, works, provider: good.provider });
      const repositoryAfterFirst = await BookRepository.openExisting({
        dbPath: dir,
      });
      const oldRow = await repositoryAfterFirst!.getById("work-1");
      repositoryAfterFirst!.close();

      const changedWorks = works.map((work) =>
        work.id === "work-1" ? { ...work, title: "Changed Title" } : work
      );
      const failing = makeFakeProvider({ failOnCall: 1 });
      await expect(
        buildIndex({
          dbPath: dir,
          works: changedWorks,
          provider: failing.provider,
        })
      ).rejects.toThrow("simulated provider failure");

      const repository = await BookRepository.openExisting({ dbPath: dir });
      expect(await repository!.countRows()).toBe(2);
      const row = await repository!.getById("work-1");
      expect(row?.title).toBe("Reliable Software");
      expect(row?.embeddingInputHash).toBe(oldRow?.embeddingInputHash);
      expect(row?.embeddedAt).toBe(oldRow?.embeddedAt);
      repository!.close();
    });
  });

  test("removes rows for works no longer present in the snapshot", async () => {
    await withTempDir(async (dir) => {
      const works = makeThreeWorks();
      const { provider, calls } = makeFakeProvider();
      await buildIndex({ dbPath: dir, works, provider });
      const callsAfterFirst = calls.length;

      const result = await buildIndex({
        dbPath: dir,
        works: works.slice(0, 2),
        provider,
      });

      expect(result.embedded).toBe(0);
      expect(result.skipped).toBe(2);
      expect(result.deletedRows).toBe(1);
      expect(result.rowsWritten).toBe(0);
      expect(calls).toHaveLength(callsAfterFirst);

      const repository = await BookRepository.openExisting({ dbPath: dir });
      expect(await repository!.countRows()).toBe(2);
      expect(await repository!.getById("work-3")).toBeNull();
      repository!.close();
    });
  });
});
