import { describe, expect, test } from "bun:test";
import {
  access,
  mkdtemp,
  readFile,
  readdir,
  rm,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Work } from "@semantic-books/schemas";
import { runCli } from "./cli";
import type { DedupedWork } from "./dedupe";
import { GoogleBooksClient, type GoogleBooksVolume } from "./google-books";
import {
  buildManifest,
  serializeManifest,
  serializeWorks,
  sha256Hex,
  writeSnapshotAtomically,
  type IngestionManifestBase,
} from "./manifest";
import {
  OpenLibraryClient,
  type OpenLibraryEdition,
  type OpenLibrarySearchDoc,
  type OpenLibraryWork,
} from "./open-library";
import {
  DEFAULT_EDITIONS_LIMIT,
  DEFAULT_INGESTION_QUERY_PLAN,
  DEFAULT_QUOTA_CONFIG,
  enrichWorksWithGoogleBooks,
  ingestCatalog,
  resolveQuotaConfig,
  selectByQuota,
  type GoogleBooksSource,
  type IngestionFixtureData,
  type OpenLibrarySource,
  type QueryPlanEntry,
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
      upstreamFailures: 0,
      skippedAfterUpstreamFailure: 0,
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
    coverage: {
      required: {
        total: 0,
        valid: 0,
        withTitle: 0,
        withValidAuthor: 0,
        withDescription: 0,
        withCategoryOrSubject: 0,
      },
      optional: {
        subtitle: 0,
        publisher: 0,
        publishedDate: 0,
        publishedYear: 0,
        coverUrl: 0,
        isbn10: 0,
        isbn13: 0,
        rating: 0,
        ratingsCount: 0,
        editions: 0,
      },
      provenance: {
        withProvenance: 0,
        withSourceUrl: 0,
        withLicense: 0,
        withAttribution: 0,
      },
      ratings: {
        withRating: 0,
        withRatingsCount: 0,
        withRatingAndCount: 0,
        popularEligible: 0,
        popularMinRatings: 10,
      },
    },
    licensing: {
      checkedAt: "2026-12-17",
      status: "reviewed",
      sources: [],
    },
    notes: [],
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

function makeDraft(
  id: string,
  overrides: Partial<DedupedWork> = {}
): DedupedWork {
  return {
    id,
    title: "Draft Work",
    authors: ["Test Author"],
    description: "Draft description.",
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
    ...overrides,
  };
}

function createGoogleSource(volumes: {
  byIsbn?: Record<string, GoogleBooksVolume[]>;
  byTitleAuthor?: Record<string, GoogleBooksVolume[]>;
}): {
  googleBooks: GoogleBooksSource;
  calls: {
    byIsbn: string[];
    byTitleAuthor: Array<{ title: string; author: string }>;
  };
} {
  const calls = {
    byIsbn: [] as string[],
    byTitleAuthor: [] as Array<{ title: string; author: string }>,
  };
  const googleBooks: GoogleBooksSource = {
    async lookupByIsbn(isbn) {
      calls.byIsbn.push(isbn);
      const items = volumes.byIsbn?.[isbn] ?? [];
      return { totalItems: items.length, items };
    },
    async lookupByTitleAuthor(title, author) {
      calls.byTitleAuthor.push({ title, author });
      const items = volumes.byTitleAuthor?.[`${title}|${author}`] ?? [];
      return { totalItems: items.length, items };
    },
  };
  return { googleBooks, calls };
}

describe("Google Books enrichment precedence", () => {
  test("keeps Open Library fields, fills gaps, and prefers Google ratings", async () => {
    const work = makeDraft("ol-OL1W", {
      title: "The Example Book",
      authors: ["Ada Lovelace"],
      description: "Open Library description.",
      categories: ["science"],
      subjects: ["Science"],
      keywords: ["science"],
      publisher: "OL Press",
      rating: 3.5,
      ratingsCount: 10,
      isbn13: ["9780131103627"],
      identifiers: { openLibraryWorkId: "OL1W" },
      provenance: [
        {
          source: "open_library",
          sourceId: "OL1W",
          sourceUrl: "https://openlibrary.org/works/OL1W",
          fields: ["title", "authors", "description"],
        },
      ],
      sourceUrl: "https://openlibrary.org/works/OL1W",
    });
    const { googleBooks, calls } = createGoogleSource({
      byIsbn: {
        "9780131103627": [
          {
            id: "gb-1",
            volumeInfo: {
              title: "the example book!",
              authors: ["ada lovelace"],
              description: "Google description should not replace OL.",
              categories: ["Philosophy"],
              publisher: "Google Press",
              publishedDate: "2020-05-01",
              imageLinks: {
                large: "http://books.google.com/cover.jpg",
              },
              industryIdentifiers: [
                { type: "ISBN_13", identifier: "9780131103627" },
              ],
              averageRating: 4.6,
              ratingsCount: 900,
              language: "en",
              canonicalVolumeLink:
                "https://books.google.com/books/about/Example.html?id=gb-1",
            },
          },
        ],
      },
    });

    const result = await enrichWorksWithGoogleBooks([work], googleBooks);

    expect(calls.byIsbn).toEqual(["9780131103627"]);
    expect(calls.byTitleAuthor).toEqual([]);
    expect(result.stats).toEqual({
      matchedByIsbn: 1,
      matchedByTitleAuthor: 0,
      weakMatchesRejected: 0,
      notMatched: 0,
      upstreamFailures: 0,
      skippedAfterUpstreamFailure: 0,
    });
    const enriched = result.works[0]!;
    expect(enriched).toMatchObject({
      id: "ol-OL1W",
      title: "The Example Book",
      authors: ["Ada Lovelace"],
      description: "Open Library description.",
      categories: ["science"],
      subjects: ["Science"],
      keywords: ["science"],
      publisher: "OL Press",
      publishedDate: "2020-05-01",
      publishedYear: 2020,
      coverUrl: "https://books.google.com/cover.jpg",
      rating: 4.6,
      ratingsCount: 900,
      isbn13: ["9780131103627"],
      source: "open_library",
      sourceUrl: "https://openlibrary.org/works/OL1W",
      identifiers: {
        openLibraryWorkId: "OL1W",
        googleBooksId: "gb-1",
      },
    });
    expect(enriched.provenance).toHaveLength(2);
    expect(enriched.provenance[1]).toMatchObject({
      source: "google_books",
      sourceId: "gb-1",
      sourceUrl:
        "https://books.google.com/books/about/Example.html?id=gb-1",
    });
    const googleFields = enriched.provenance[1]?.fields ?? [];
    expect(googleFields).toEqual(
      expect.arrayContaining([
        "publishedDate",
        "publishedYear",
        "coverUrl",
        "rating",
        "ratingsCount",
        "googleBooksId",
      ])
    );
    expect(googleFields).not.toContain("description");
    expect(googleFields).not.toContain("categories");
    expect(googleFields).not.toContain("publisher");
  });

  test("falls back to title+author lookup and fills missing Open Library fields", async () => {
    const work = makeDraft("work-fallback", {
      title: "Filled Work",
      authors: ["Fallback Author"],
      description: "",
      categories: [],
      subjects: [],
      keywords: [],
    });
    const { googleBooks, calls } = createGoogleSource({
      byTitleAuthor: {
        "Filled Work|Fallback Author": [
          {
            id: "gb-fill",
            volumeInfo: {
              title: "filled work!",
              authors: ["fallback author"],
              description: "Google filled description.",
              categories: ["Self-Help"],
              publisher: "Google Press",
              publishedDate: "2021",
              imageLinks: {
                thumbnail: "http://books.google.com/fill.jpg",
              },
              averageRating: 4.2,
              ratingsCount: 50,
              language: "en",
              infoLink: "https://books.google.com/books?id=gb-fill",
            },
          },
        ],
      },
    });

    const result = await enrichWorksWithGoogleBooks([work], googleBooks);

    expect(calls.byIsbn).toEqual([]);
    expect(calls.byTitleAuthor).toEqual([
      { title: "Filled Work", author: "Fallback Author" },
    ]);
    expect(result.stats).toEqual({
      matchedByIsbn: 0,
      matchedByTitleAuthor: 1,
      weakMatchesRejected: 0,
      notMatched: 0,
      upstreamFailures: 0,
      skippedAfterUpstreamFailure: 0,
    });
    const enriched = result.works[0]!;
    expect(enriched).toMatchObject({
      title: "Filled Work",
      authors: ["Fallback Author"],
      description: "Google filled description.",
      categories: ["self-improvement"],
      subjects: ["Self-Help"],
      keywords: ["self help"],
      publisher: "Google Press",
      publishedDate: "2021",
      publishedYear: 2021,
      coverUrl: "https://books.google.com/fill.jpg",
      rating: 4.2,
      ratingsCount: 50,
      identifiers: { googleBooksId: "gb-fill" },
    });
    expect(enriched.provenance).toHaveLength(1);
    expect(enriched.provenance[0]?.fields).toEqual(
      expect.arrayContaining([
        "description",
        "categories",
        "subjects",
        "keywords",
        "publisher",
        "coverUrl",
        "rating",
        "ratingsCount",
      ])
    );
  });

  test("records Google Books upstream failure and skips remaining lookups", async () => {
    const works = [
      makeDraft("work-a", {
        title: "First Book",
        authors: ["First Author"],
        isbn13: ["9780131103627"],
      }),
      makeDraft("work-b", {
        title: "Second Book",
        authors: ["Second Author"],
        isbn13: ["9780306406157"],
      }),
    ];
    let calls = 0;
    const googleBooks: GoogleBooksSource = {
      async lookupByIsbn() {
        calls += 1;
        throw new Error("Google Books quota exhausted");
      },
      async lookupByTitleAuthor() {
        calls += 1;
        throw new Error("Google Books quota exhausted");
      },
    };

    const result = await enrichWorksWithGoogleBooks(works, googleBooks);

    expect(calls).toBe(1);
    expect(result.works).toEqual(works);
    expect(result.stats).toEqual({
      matchedByIsbn: 0,
      matchedByTitleAuthor: 0,
      weakMatchesRejected: 0,
      notMatched: 0,
      upstreamFailures: 1,
      skippedAfterUpstreamFailure: 1,
    });
  });

  test("rejects weak title/author matches without merging metadata", async () => {
    const work = makeDraft("ol-OL2W", {
      title: "Strong Title",
      authors: ["Right Author"],
      description: "OL description",
      isbn13: ["9780131103627"],
      identifiers: { openLibraryWorkId: "OL2W" },
    });
    const { googleBooks } = createGoogleSource({
      byIsbn: {
        "9780131103627": [
          {
            id: "gb-wrong-author",
            volumeInfo: {
              title: "Strong Title",
              authors: ["Wrong Author"],
              description: "Should never be merged.",
            },
          },
        ],
      },
      byTitleAuthor: {
        "Strong Title|Right Author": [
          {
            id: "gb-wrong-title",
            volumeInfo: {
              title: "Different Title",
              authors: ["Right Author"],
              description: "Should never be merged either.",
            },
          },
        ],
      },
    });

    const result = await enrichWorksWithGoogleBooks([work], googleBooks);

    expect(result.works[0]).toEqual(work);
    expect(result.stats).toEqual({
      matchedByIsbn: 0,
      matchedByTitleAuthor: 0,
      weakMatchesRejected: 1,
      notMatched: 1,
      upstreamFailures: 0,
      skippedAfterUpstreamFailure: 0,
    });
  });
});

describe("quota selection", () => {
  test("resolves default quota configuration with the documented cap", () => {
    expect(resolveQuotaConfig(DEFAULT_QUOTA_CONFIG)).toEqual({
      targetWorks: 2000,
      minPerCategory: 100,
      maxPerCategory: 240,
      maxCategoryShare: 0.12,
      seed: "book-discovery-mvp-v1",
    });
  });

  test("meets category floors, respects caps, reports shortfalls, and is deterministic", () => {
    const works = [
      ...Array.from({ length: 5 }, (_, index) =>
        makeDraft(`sci-${index + 1}`, {
          title: `Science ${index + 1}`,
          categories: ["science"],
        })
      ),
      ...Array.from({ length: 5 }, (_, index) =>
        makeDraft(`tech-${index + 1}`, {
          title: `Technology ${index + 1}`,
          categories: ["technology"],
        })
      ),
      makeDraft("fic-1", { title: "Fiction 1", categories: ["fiction"] }),
    ];
    const quota = {
      targetWorks: 4,
      minPerCategory: 1,
      maxPerCategory: 2,
      maxCategoryShare: 0.5,
      seed: "seed-a",
    };

    const result = selectByQuota(works, quota);
    const reversed = selectByQuota([...works].reverse(), quota);
    const coverage = Object.fromEntries(
      result.stats.categoryCoverage.map((entry) => [entry.slug, entry])
    );

    expect(result.works).toHaveLength(4);
    expect(result.stats.selectedWorks).toBe(4);
    expect(result.stats.config).toEqual(quota);
    expect(coverage.technology).toMatchObject({
      available: 5,
      selected: 2,
      shortfall: 0,
    });
    expect(coverage.science).toMatchObject({
      available: 5,
      selected: 1,
      shortfall: 0,
    });
    expect(coverage.fiction).toMatchObject({
      available: 1,
      selected: 1,
      shortfall: 0,
    });
    expect(coverage.history).toMatchObject({
      available: 0,
      selected: 0,
      shortfall: 1,
    });
    expect(result.stats.categoryCoverage).toHaveLength(15);
    expect(result.works.map((work) => work.id)).toEqual(
      [...result.works.map((work) => work.id)].sort()
    );
    expect(reversed.works.map((work) => work.id)).toEqual(
      result.works.map((work) => work.id)
    );
  });

  test("interleaves rating signal with mid-list works deterministically", () => {
    const works = [
      makeDraft("rated-a", {
        title: "Rated A",
        rating: 4.5,
        ratingsCount: 25,
      }),
      makeDraft("unrated-a", { title: "Unrated A" }),
      makeDraft("rated-b", {
        title: "Rated B",
        rating: 4.1,
        ratingsCount: 10,
      }),
      makeDraft("unrated-b", { title: "Unrated B" }),
    ];
    const quota = {
      targetWorks: 2,
      minPerCategory: 0,
      maxPerCategory: 3,
      maxCategoryShare: 1,
      seed: "mix-seed",
    };

    const first = selectByQuota(works, quota);
    const second = selectByQuota([...works].reverse(), quota);

    expect(first.works).toHaveLength(2);
    expect(first.works.filter((work) => work.rating !== undefined)).toHaveLength(
      1
    );
    expect(first.works.filter((work) => work.rating === undefined)).toHaveLength(
      1
    );
    expect(second.works.map((work) => work.id)).toEqual(
      first.works.map((work) => work.id)
    );
  });
});

function createOrchestratorFakeSources(): {
  openLibrary: OpenLibrarySource;
  googleBooks: GoogleBooksSource;
  calls: {
    searches: Array<{ subject?: string; q?: string; limit?: number }>;
    detailWorkIds: string[];
    googleByIsbn: string[];
    googleByTitleAuthor: Array<{ title: string; author: string }>;
  };
} {
  const searchDocsBySubject: Record<string, OpenLibrarySearchDoc[]> = {
    Science: [
      {
        key: "/works/OL1W",
        title: "Data Book",
        author_name: ["Author One"],
        subject: ["Science"],
        first_publish_year: 2020,
        isbn: ["9780131103627"],
        ratings_average: 3.5,
        ratings_count: 10,
      },
      {
        key: "/works/OL2W",
        title: "No Author Book",
        subject: ["Science"],
        first_publish_year: 2021,
      },
    ],
    Technology: [
      {
        key: "/works/OL3W",
        title: "Computing Book",
        author_name: ["Author Three"],
        subject: ["Technology"],
        first_publish_year: 2019,
      },
      {
        key: "/works/OL2W",
        title: "No Author Book",
        subject: ["Science"],
        first_publish_year: 2021,
      },
    ],
  };
  const works: Record<string, OpenLibraryWork> = {
    OL1W: {
      key: "/works/OL1W",
      title: "Data Book",
      description: "OL description",
      subjects: ["Science"],
      first_publish_date: "2020",
      authors: [{ author: { key: "/authors/OL1A" } }],
    },
    OL2W: {
      key: "/works/OL2W",
      title: "No Author Book",
      description: "No author work description",
      subjects: ["Science"],
      first_publish_date: "2021",
    },
    OL3W: {
      key: "/works/OL3W",
      title: "Computing Book",
      subjects: ["Technology"],
      first_publish_date: "2019",
    },
  };
  const editions: Record<string, OpenLibraryEdition[]> = {
    OL1W: [
      {
        key: "/books/OL1M",
        title: "Data Book Edition",
        isbn_13: ["9780131103627"],
        publish_date: "2020",
        works: [{ key: "/works/OL1W" }],
        languages: [{ key: "/languages/eng" }],
      },
    ],
  };
  const calls = {
    searches: [] as Array<{ subject?: string; q?: string; limit?: number }>,
    detailWorkIds: [] as string[],
    googleByIsbn: [] as string[],
    googleByTitleAuthor: [] as Array<{ title: string; author: string }>,
  };

  const openLibrary: OpenLibrarySource = {
    async searchWorks(params) {
      calls.searches.push({
        subject: params.subject,
        q: params.q,
        limit: params.limit,
      });
      const key = params.subject ?? params.q ?? "";
      const docs = searchDocsBySubject[key] ?? [];
      return { numFound: docs.length, start: 0, docs };
    },
    async getWork(workId) {
      calls.detailWorkIds.push(workId);
      const work = works[workId];
      if (work === undefined) {
        throw new Error(`Missing fake work ${workId}`);
      }
      return work;
    },
    async getWorkEditions(workId) {
      return { entries: editions[workId] ?? [] };
    },
  };

  const googleByIsbn: Record<string, GoogleBooksVolume[]> = {
    "9780131103627": [
      {
        id: "gb-1",
        volumeInfo: {
          title: "data book!",
          authors: ["author one"],
          description: "Google should not overwrite OL description.",
          categories: ["Philosophy"],
          publisher: "Google Press",
          publishedDate: "2020-05-01",
          imageLinks: { thumbnail: "http://books.google.com/data.jpg" },
          industryIdentifiers: [
            { type: "ISBN_13", identifier: "9780131103627" },
          ],
          averageRating: 4.8,
          ratingsCount: 500,
          language: "en",
          canonicalVolumeLink:
            "https://books.google.com/books/about/Data.html?id=gb-1",
        },
      },
    ],
  };
  const googleByTitleAuthor: Record<string, GoogleBooksVolume[]> = {
    "Computing Book|Author Three": [
      {
        id: "gb-3",
        volumeInfo: {
          title: "Computing Book",
          authors: ["Author Three"],
          description: "Filled by Google",
          categories: ["Technology"],
          publisher: "Google Press",
          publishedDate: "2019",
          imageLinks: { thumbnail: "http://books.google.com/computing.jpg" },
          averageRating: 4.5,
          ratingsCount: 100,
          language: "en",
          infoLink: "https://books.google.com/books?id=gb-3",
        },
      },
    ],
  };

  const googleBooks: GoogleBooksSource = {
    async lookupByIsbn(isbn) {
      calls.googleByIsbn.push(isbn);
      const items = googleByIsbn[isbn] ?? [];
      return { totalItems: items.length, items };
    },
    async lookupByTitleAuthor(title, author) {
      calls.googleByTitleAuthor.push({ title, author });
      const items = googleByTitleAuthor[`${title}|${author}`] ?? [];
      return { totalItems: items.length, items };
    },
  };

  return { openLibrary, googleBooks, calls };
}

describe("ingestCatalog orchestration", () => {
  test("composes discovery, detail fetch, normalization, dedupe, enrichment, eligibility, and quotas deterministically", async () => {
    const queryPlan: QueryPlanEntry[] = [
      { category: "science", subject: "Science", limit: 2 },
      { category: "technology", subject: "Technology", limit: 2 },
    ];
    const options = {
      queryPlan,
      quota: {
        targetWorks: 3,
        minPerCategory: 1,
        maxPerCategory: 2,
        maxCategoryShare: 0.5,
        seed: "orch-seed",
      },
      timestamp: "2026-12-17T00:00:00.000Z",
    };

    const firstSources = createOrchestratorFakeSources();
    const first = await ingestCatalog({
      openLibrary: firstSources.openLibrary,
      googleBooks: firstSources.googleBooks,
      ...options,
    });

    expect(first.manifest).toMatchObject({
      schemaVersion: 1,
      generatedAt: "2026-12-17T00:00:00.000Z",
      queryPlan,
      quota: {
        targetWorks: 3,
        minPerCategory: 1,
        maxPerCategory: 2,
        maxCategoryShare: 0.5,
        seed: "orch-seed",
      },
      counts: {
        discovered: 4,
        detailRecords: 3,
        dedupedWorks: 3,
        eligibleWorks: 2,
        rejectedWorks: 1,
        selectedWorks: 2,
      },
      dedupe: {
        inputRecords: 3,
        outputWorks: 3,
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
        matchedByIsbn: 1,
        matchedByTitleAuthor: 1,
        weakMatchesRejected: 0,
        notMatched: 1,
        upstreamFailures: 0,
        skippedAfterUpstreamFailure: 0,
      },
      eligibilityRejections: {
        total: 1,
        byReason: {
          missing_title: 0,
          missing_author: 1,
          missing_description: 0,
          missing_category_or_subject: 0,
        },
        items: [
          {
            workId: "ol-OL2W",
            title: "No Author Book",
            reasons: ["missing_author"],
          },
        ],
      },
      provenance: {
        worksByPrimarySource: { open_library: 2, google_books: 0 },
        provenanceEntriesBySource: { open_library: 2, google_books: 2 },
        googleEnrichedWorks: 2,
      },
      uncategorized: { eligibleWorks: 0, selectedWorks: 0 },
    });
    expect(first.manifest.coverage).toMatchObject({
      required: {
        total: 2,
        valid: 2,
        withTitle: 2,
        withValidAuthor: 2,
        withDescription: 2,
        withCategoryOrSubject: 2,
      },
      ratings: {
        withRating: 2,
        withRatingsCount: 2,
        withRatingAndCount: 2,
        popularEligible: 2,
        popularMinRatings: 10,
      },
    });
    expect(first.manifest.coverage.optional.editions).toBe(1);
    expect(first.manifest.coverage.provenance).toEqual({
      withProvenance: 2,
      withSourceUrl: 2,
      withLicense: 2,
      withAttribution: 2,
    });
    expect(first.manifest.licensing).toMatchObject({
      checkedAt: "2026-12-17",
      status: "reviewed",
    });
    expect(first.manifest.licensing.sources.map((entry) => entry.source)).toEqual([
      "open_library",
      "google_books",
    ]);
    const openLibraryLicense = first.manifest.licensing.sources.find(
      (entry) => entry.source === "open_library"
    );
    expect(openLibraryLicense?.termsUrl).toBe(
      "https://openlibrary.org/developers/api"
    );
    expect(openLibraryLicense?.fieldsInSnapshot).toContain("title");
    const googleLicense = first.manifest.licensing.sources.find(
      (entry) => entry.source === "google_books"
    );
    expect(googleLicense?.termsUrl).toBe(
      "https://developers.google.com/books/terms"
    );
    expect(googleLicense?.fieldsInSnapshot).toContain("description");
    expect(
      first.manifest.notes.some((note) => note.includes("Eligibility rejections: 1"))
    ).toBe(true);
    expect(
      first.manifest.notes.some((note) =>
        note.includes("Category shortfalls documented: 13")
      )
    ).toBe(true);
    expect(first.manifest.categoryCoverage).toHaveLength(15);
    const coverage = Object.fromEntries(
      first.manifest.categoryCoverage.map((entry) => [entry.slug, entry])
    );
    expect(coverage.science).toMatchObject({
      available: 1,
      selected: 1,
      shortfall: 0,
    });
    expect(coverage.technology).toMatchObject({
      available: 1,
      selected: 1,
      shortfall: 0,
    });
    expect(coverage.fiction).toMatchObject({
      available: 0,
      selected: 0,
      shortfall: 1,
    });

    expect(firstSources.calls.searches).toEqual([
      { subject: "Science", q: undefined, limit: 2 },
      { subject: "Technology", q: undefined, limit: 2 },
    ]);
    expect(firstSources.calls.detailWorkIds).toEqual([
      "OL1W",
      "OL2W",
      "OL3W",
    ]);
    expect(firstSources.calls.googleByIsbn).toEqual(["9780131103627"]);
    expect(firstSources.calls.googleByTitleAuthor).toEqual([
      { title: "Computing Book", author: "Author Three" },
    ]);

    expect(first.works.map((work) => work.id)).toEqual([
      "ol-OL1W",
      "ol-OL3W",
    ]);
    expect(first.works[0]).toMatchObject({
      id: "ol-OL1W",
      title: "Data Book",
      authors: ["Author One"],
      description: "OL description",
      categories: ["science"],
      publisher: "Google Press",
      publishedDate: "2020",
      publishedYear: 2020,
      coverUrl: "https://books.google.com/data.jpg",
      rating: 4.8,
      ratingsCount: 500,
      language: "en",
      source: "open_library",
      identifiers: { openLibraryWorkId: "OL1W", googleBooksId: "gb-1" },
      createdAt: "2026-12-17T00:00:00.000Z",
      updatedAt: "2026-12-17T00:00:00.000Z",
    });
    expect(first.works[0]?.editions.map((edition) => edition.editionId)).toEqual(
      ["OL1M"]
    );
    expect(first.works[0]?.provenance.map((entry) => entry.source)).toEqual([
      "open_library",
      "google_books",
    ]);
    expect(first.works[1]).toMatchObject({
      id: "ol-OL3W",
      title: "Computing Book",
      authors: ["Author Three"],
      description: "Filled by Google",
      categories: ["technology"],
      publisher: "Google Press",
      coverUrl: "https://books.google.com/computing.jpg",
      rating: 4.5,
      ratingsCount: 100,
      identifiers: { openLibraryWorkId: "OL3W", googleBooksId: "gb-3" },
      createdAt: "2026-12-17T00:00:00.000Z",
      updatedAt: "2026-12-17T00:00:00.000Z",
    });

    const secondSources = createOrchestratorFakeSources();
    const second = await ingestCatalog({
      openLibrary: secondSources.openLibrary,
      googleBooks: secondSources.googleBooks,
      ...options,
    });
    expect(second).toEqual(first);
  });

  test("search_first detail policy skips detail calls for complete search records and fetches missing ones", async () => {
    const calls = {
      workIds: [] as string[],
      editionIds: [] as string[],
    };
    const openLibrary: OpenLibrarySource = {
      async searchWorks() {
        return {
          numFound: 2,
          start: 0,
          docs: [
            {
              key: "/works/OL10W",
              title: "Complete Search Book",
              author_name: ["Search Author"],
              subject: ["Science"],
              description: "Search description.",
              edition_key: ["OL100M"],
            },
            {
              key: "/works/OL11W",
              title: "Missing Description",
              author_name: ["Other Author"],
              subject: ["Fantasy"],
              edition_key: ["OL110M"],
            },
          ],
        };
      },
      async getWork(workId) {
        calls.workIds.push(workId);
        return {
          key: `/works/${workId}`,
          title: "Missing Description",
          description: "Detail description.",
          subjects: ["Fantasy"],
        };
      },
      async getWorkEditions(workId) {
        calls.editionIds.push(workId);
        return { size: 0, entries: [] };
      },
    };
    const googleBooks: GoogleBooksSource = {
      async lookupByIsbn() {
        return { totalItems: 0, items: [] };
      },
      async lookupByTitleAuthor() {
        return { totalItems: 0, items: [] };
      },
    };

    const result = await ingestCatalog({
      openLibrary,
      googleBooks,
      detailPolicy: "search_first",
      queryPlan: [{ category: "science", subject: "Science", limit: 10 }],
      quota: {
        targetWorks: 2,
        minPerCategory: 0,
        maxPerCategory: 2,
        maxCategoryShare: 1,
        seed: "search-first-seed",
      },
      timestamp: "2026-12-17T00:00:00.000Z",
    });

    expect(calls.workIds).toEqual(["OL11W"]);
    expect(calls.editionIds).toEqual([]);
    expect(result.works).toHaveLength(2);
    expect(result.works.find((work) => work.id === "ol-OL10W")).toMatchObject({
      description: "Search description.",
    });
    expect(
      result.works.find((work) => work.id === "ol-OL10W")?.editions.map(
        (edition) => edition.editionId
      )
    ).toEqual(["OL100M"]);
    expect(result.works.find((work) => work.id === "ol-OL11W")).toMatchObject({
      description: "Detail description.",
    });
  });

  test("search_first skips detail calls once complete search records cover the target", async () => {
    let detailCalls = 0;
    const openLibrary: OpenLibrarySource = {
      async searchWorks() {
        return {
          numFound: 3,
          start: 0,
          docs: [
            {
              key: "/works/OL20W",
              title: "Complete One",
              author_name: ["Author One"],
              subject: ["Science"],
              description: "First description.",
            },
            {
              key: "/works/OL21W",
              title: "Complete Two",
              author_name: ["Author Two"],
              subject: ["Science"],
              description: "Second description.",
            },
            {
              key: "/works/OL22W",
              title: "No Description",
              author_name: ["Author Three"],
              subject: ["Science"],
            },
          ],
        };
      },
      async getWork(workId) {
        detailCalls += 1;
        throw new Error(`Unexpected detail fetch for ${workId}`);
      },
      async getWorkEditions(workId) {
        detailCalls += 1;
        throw new Error(`Unexpected edition fetch for ${workId}`);
      },
    };
    const googleBooks: GoogleBooksSource = {
      async lookupByIsbn() {
        return { totalItems: 0, items: [] };
      },
      async lookupByTitleAuthor() {
        return { totalItems: 0, items: [] };
      },
    };

    const result = await ingestCatalog({
      openLibrary,
      googleBooks,
      detailPolicy: "search_first",
      queryPlan: [{ category: "science", subject: "Science", limit: 10 }],
      quota: {
        targetWorks: 2,
        minPerCategory: 0,
        maxPerCategory: 2,
        maxCategoryShare: 1,
        seed: "skip-detail-seed",
      },
      timestamp: "2026-12-17T00:00:00.000Z",
    });

    expect(detailCalls).toBe(0);
    expect(result.works.map((work) => work.id)).toEqual([
      "ol-OL20W",
      "ol-OL21W",
    ]);
    expect(result.manifest.eligibilityRejections.byReason.missing_description).toBe(
      1
    );
  });

  test("defines a deterministic default query plan covering all 15 categories", () => {
    expect(
      new Set(DEFAULT_INGESTION_QUERY_PLAN.map((entry) => entry.category)).size
    ).toBe(15);
    expect(
      DEFAULT_INGESTION_QUERY_PLAN.every(
        (entry) => (entry.subject?.trim() ?? "") !== "" && entry.limit > 0
      )
    ).toBe(true);
  });
});

const cliSearchDoc: OpenLibrarySearchDoc = {
  key: "/works/OL1W",
  title: "CLI Book",
  author_name: ["CLI Author"],
  subject: ["Physics"],
  first_publish_year: 2022,
};

function createCliFixture(): IngestionFixtureData {
  return {
    searches: {
      Physics: [cliSearchDoc],
    },
    works: {
      OL1W: {
        key: "/works/OL1W",
        title: "CLI Book",
        description: "CLI description",
        subjects: ["Science"],
        first_publish_date: "2022",
      },
    },
    editions: {
      OL1W: [],
    },
  };
}

function jsonResponse(body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status: 200,
    headers: { "content-type": "application/json" },
  });
}

function createCliNetworkFetch(): {
  fetchImpl: (input: string) => Promise<Response>;
  getCalls: () => number;
} {
  let calls = 0;
  const fetchImpl = async (input: string): Promise<Response> => {
    calls += 1;
    const url = new URL(input);
    if (
      url.hostname === "openlibrary.org" &&
      url.pathname === "/search.json"
    ) {
      const docs =
        url.searchParams.get("subject") === "Physics" ? [cliSearchDoc] : [];
      return jsonResponse({ numFound: docs.length, start: 0, docs });
    }
    if (
      url.hostname === "openlibrary.org" &&
      url.pathname === "/works/OL1W.json"
    ) {
      return jsonResponse({
        key: "/works/OL1W",
        title: "CLI Book",
        description: "CLI description",
        subjects: ["Science"],
        first_publish_date: "2022",
      });
    }
    if (
      url.hostname === "openlibrary.org" &&
      url.pathname === "/works/OL1W/editions.json"
    ) {
      return jsonResponse({ size: 0, entries: [] });
    }
    if (
      url.hostname === "www.googleapis.com" &&
      url.pathname === "/books/v1/volumes"
    ) {
      return jsonResponse({ totalItems: 0, items: [] });
    }
    throw new Error(`Unexpected fetch URL: ${input}`);
  };
  return { fetchImpl, getCalls: () => calls };
}

describe("ingestion CLI", () => {
  test("runs fixture mode, writes atomic artifacts, and reruns byte-identically", async () => {
    const dir = await createTempDir();
    try {
      const fixturePath = join(dir, "fixture.json");
      const outDir = join(dir, "out");
      await writeFile(
        fixturePath,
        JSON.stringify(createCliFixture()),
        "utf8"
      );

      const stdout: string[] = [];
      const first = await runCli(
        [
          "--mode",
          "fixture",
          "--fixture",
          fixturePath,
          "--out-dir",
          outDir,
          "--timestamp",
          "2026-12-17T00:00:00.000Z",
        ],
        { stdout: (text) => stdout.push(text) }
      );

      expect(first.mode).toBe("fixture");
      expect(first.dryRun).toBe(false);
      expect(first.worksCount).toBe(1);
      expect(first.generatedAt).toBe("2026-12-17T00:00:00.000Z");
      expect(JSON.parse(stdout.join("\n"))).toMatchObject({
        mode: "fixture",
        dryRun: false,
        booksPath: join(outDir, "books.json"),
        manifestPath: join(outDir, "manifest.json"),
        worksCount: 1,
      });

      const booksPath = join(outDir, "books.json");
      const manifestPath = join(outDir, "manifest.json");
      const firstBooks = await readFile(booksPath, "utf8");
      const firstManifest = await readFile(manifestPath, "utf8");
      const books = JSON.parse(firstBooks) as Work[];
      expect(books).toHaveLength(1);
      expect(books[0]).toMatchObject({
        id: "ol-OL1W",
        title: "CLI Book",
        createdAt: "2026-12-17T00:00:00.000Z",
        updatedAt: "2026-12-17T00:00:00.000Z",
      });
      const manifest = JSON.parse(firstManifest) as {
        generatedAt: string;
        checksums: { booksJsonSha256: string };
        counts: Record<string, number>;
      };
      expect(manifest.generatedAt).toBe("2026-12-17T00:00:00.000Z");
      expect(manifest.checksums.booksJsonSha256).toBe(sha256Hex(firstBooks));
      expect(manifest.counts).toMatchObject({
        discovered: 1,
        detailRecords: 1,
        dedupedWorks: 1,
        eligibleWorks: 1,
        rejectedWorks: 0,
        selectedWorks: 1,
      });

      await runCli(
        ["--mode", "fixture", "--fixture", fixturePath, "--out-dir", outDir],
        { stdout: () => undefined }
      );
      expect(await readFile(booksPath, "utf8")).toBe(firstBooks);
      expect(await readFile(manifestPath, "utf8")).toBe(firstManifest);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  test("supports --dry-run without writing snapshot artifacts", async () => {
    const dir = await createTempDir();
    try {
      const fixturePath = join(dir, "fixture.json");
      const outDir = join(dir, "dry-out");
      await writeFile(
        fixturePath,
        JSON.stringify(createCliFixture()),
        "utf8"
      );
      const stdout: string[] = [];

      const result = await runCli(
        [
          "--mode",
          "fixture",
          "--fixture",
          fixturePath,
          "--out-dir",
          outDir,
          "--dry-run",
          "--timestamp",
          "2026-12-17T00:00:00.000Z",
        ],
        { stdout: (text) => stdout.push(text) }
      );

      expect(result.dryRun).toBe(true);
      expect(result.worksCount).toBe(1);
      await expect(access(outDir)).rejects.toThrow();
      expect(JSON.parse(stdout.join("\n")).dryRun).toBe(true);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  test("runs cache mode entirely from cached raw responses without network access", async () => {
    const dir = await createTempDir();
    try {
      const cacheDir = join(dir, "cache");
      const outDir = join(dir, "cache-out");
      const network = createCliNetworkFetch();
      const seedFetch = async (input: string): Promise<Response> => {
        return network.fetchImpl(input);
      };
      const seedOpenLibrary = new OpenLibraryClient({
        cacheDir,
        fetchImpl: seedFetch,
        minIntervalMs: 0,
        retries: 0,
      });
      for (const entry of DEFAULT_INGESTION_QUERY_PLAN) {
        await seedOpenLibrary.searchWorks({
          subject: entry.subject,
          limit: entry.limit,
        });
      }
      await seedOpenLibrary.getWork("OL1W");
      await seedOpenLibrary.getWorkEditions("OL1W", {
        limit: DEFAULT_EDITIONS_LIMIT,
      });
      const seedGoogleBooks = new GoogleBooksClient({
        cacheDir,
        fetchImpl: seedFetch,
        minIntervalMs: 0,
        retries: 0,
      });
      await seedGoogleBooks.lookupByTitleAuthor("CLI Book", "CLI Author");
      const callsAfterSeed = network.getCalls();

      const result = await runCli(
        [
          "--mode",
          "cache",
          "--cache-dir",
          cacheDir,
          "--out-dir",
          outDir,
          "--timestamp",
          "2026-12-17T00:00:00.000Z",
        ],
        {
          stdout: () => undefined,
          fetchImpl: async () => {
            throw new Error("cache mode must not call injected fetch");
          },
        }
      );

      expect(result.mode).toBe("cache");
      expect(result.worksCount).toBe(1);
      expect(network.getCalls()).toBe(callsAfterSeed);
      expect(
        await readFile(join(outDir, "books.json"), "utf8")
      ).toContain("CLI Book");
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  test("runs live mode through the network fetch path and caches raw responses", async () => {
    const dir = await createTempDir();
    try {
      const cacheDir = join(dir, "live-cache");
      const outDir = join(dir, "live-out");
      const network = createCliNetworkFetch();

      const result = await runCli(
        [
          "--mode",
          "live",
          "--cache-dir",
          cacheDir,
          "--out-dir",
          outDir,
          "--timestamp",
          "2026-12-17T00:00:00.000Z",
        ],
        {
          stdout: () => undefined,
          fetchImpl: network.fetchImpl,
          minIntervalMs: 0,
        }
      );

      expect(result.mode).toBe("live");
      expect(result.worksCount).toBe(1);
      expect(network.getCalls()).toBeGreaterThan(0);
      expect((await readdir(join(cacheDir, "open_library"))).length).toBeGreaterThan(
        0
      );
      expect(
        await readFile(join(outDir, "books.json"), "utf8")
      ).toContain("CLI Book");
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});
