import { describe, expect, test } from "bun:test";
import { mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Work } from "@semantic-books/schemas";
import type { DedupedWork } from "./dedupe";
import type { GoogleBooksVolume } from "./google-books";
import {
  buildManifest,
  serializeManifest,
  serializeWorks,
  sha256Hex,
  writeSnapshotAtomically,
  type IngestionManifestBase,
} from "./manifest";
import {
  DEFAULT_QUOTA_CONFIG,
  enrichWorksWithGoogleBooks,
  resolveQuotaConfig,
  selectByQuota,
  type GoogleBooksSource,
} from "./orchestrator";

async function createTempDir(): Promise<string> {
  return mkdtemp(join(tmpdir(), "semantic-books-ingestion-"));
}

function makeWork(id: string, overrides: Partial<Work> = {}): Work {
  return {
    id,
    title: "Test Work",
    authors: ["Test Author"],
    description: "Test description.",
    categories: ["science"],
    subjects: ["Science"],
    keywords: ["science"],
    isbn10: [],
    isbn13: [],
    language: "en",
    editions: [],
    identifiers: {},
    provenance: [],
    source: "open_library",
    createdAt: "2026-12-17T00:00:00.000Z",
    updatedAt: "2026-12-17T00:00:00.000Z",
    ...overrides,
  };
}

function makeManifestBase(
  overrides: Partial<IngestionManifestBase> = {}
): IngestionManifestBase {
  return {
    schemaVersion: 1,
    generatedAt: "2026-12-17T00:00:00.000Z",
    queryPlan: [],
    quota: {
      targetWorks: 10,
      minPerCategory: 1,
      maxPerCategory: 5,
      maxCategoryShare: 0.5,
      seed: "test-seed",
    },
    counts: {
      discovered: 0,
      detailRecords: 0,
      dedupedWorks: 0,
      eligibleWorks: 0,
      rejectedWorks: 0,
      selectedWorks: 0,
    },
    dedupe: {
      inputRecords: 0,
      outputWorks: 0,
      mergedRecords: 0,
      matchesByLevel: {
        isbn13: 0,
        isbn10: 0,
        open_library_work_id: 0,
        title_author: 0,
      },
      conflictsRejected: 0,
    },
    enrichment: {
      matchedByIsbn: 0,
      matchedByTitleAuthor: 0,
      weakMatchesRejected: 0,
      notMatched: 0,
    },
    eligibilityRejections: {
      total: 0,
      byReason: {
        missing_title: 0,
        missing_author: 0,
        missing_description: 0,
        missing_category_or_subject: 0,
      },
      items: [],
    },
    categoryCoverage: [],
    provenance: {
      worksByPrimarySource: { open_library: 0, google_books: 0 },
      provenanceEntriesBySource: { open_library: 0, google_books: 0 },
      googleEnrichedWorks: 0,
    },
    uncategorized: { eligibleWorks: 0, selectedWorks: 0 },
    ...overrides,
  };
}

describe("manifest and snapshot serialization", () => {
  test("serializes works with stable pretty JSON and attaches a SHA-256 checksum", () => {
    const works = [makeWork("ol-OL1W"), makeWork("work-abc", { title: "Second" })];
    const booksJson = serializeWorks(works);
    const manifest = buildManifest(makeManifestBase(), booksJson);
    const manifestJson = serializeManifest(manifest);

    expect(booksJson.endsWith("\n")).toBe(true);
    expect(booksJson).toBe(`${JSON.stringify(works, null, 2)}\n`);
    expect(manifest.checksums).toEqual({
      algorithm: "sha256",
      booksJsonSha256: sha256Hex(booksJson),
    });
    expect(manifestJson).toBe(`${JSON.stringify(manifest, null, 2)}\n`);
    expect(manifestJson).toBe(serializeManifest(manifest));
  });

  test("writes books.json and manifest.json atomically with no temp files left behind", async () => {
    const dir = await createTempDir();
    try {
      const booksPath = join(dir, "nested", "books.json");
      const manifestPath = join(dir, "nested", "manifest.json");
      const works = [makeWork("ol-OL1W")];

      const result = await writeSnapshotAtomically({
        booksPath,
        manifestPath,
        works,
        manifest: makeManifestBase(),
      });

      const writtenBooks = await readFile(booksPath, "utf8");
      const writtenManifest = await readFile(manifestPath, "utf8");
      expect(writtenBooks).toBe(result.booksJson);
      expect(writtenManifest).toBe(result.manifestJson);
      expect(result.booksSha256).toBe(sha256Hex(writtenBooks));
      expect(JSON.parse(writtenManifest).checksums.booksJsonSha256).toBe(
        result.booksSha256
      );
      expect((await readdir(join(dir, "nested"))).sort()).toEqual([
        "books.json",
        "manifest.json",
      ]);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  test("leaves existing snapshot artifacts untouched when writing fails", async () => {
    const dir = await createTempDir();
    try {
      const booksPath = join(dir, "books.json");
      const manifestPath = join(dir, "blocked", "manifest.json");
      await writeFile(booksPath, "existing books\n", "utf8");
      await writeFile(join(dir, "blocked"), "not a directory", "utf8");

      await expect(
        writeSnapshotAtomically({
          booksPath,
          manifestPath,
          works: [makeWork("ol-OL1W")],
          manifest: makeManifestBase(),
        })
      ).rejects.toThrow();

      expect(await readFile(booksPath, "utf8")).toBe("existing books\n");
      const entries = await readdir(dir);
      expect(entries.filter((entry) => entry.includes(".tmp-"))).toEqual([]);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});
