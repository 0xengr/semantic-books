import { describe, expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import type { Work } from "@semantic-books/schemas";
import { CATEGORY_SLUGS } from "./taxonomy";
import { OPEN_LIBRARY_ATTRIBUTION, OPEN_LIBRARY_LICENSE } from "./licensing";
import { validateCatalogSnapshot } from "./snapshot-validation";

function makeWork(id: string, overrides: Partial<Work> = {}): Work {
  return {
    id,
    title: `Work ${id}`,
    authors: ["Test Author"],
    description: "A test description.",
    categories: ["science"],
    subjects: ["Science"],
    keywords: ["science"],
    isbn10: [],
    isbn13: [],
    language: "en",
    editions: [],
    identifiers: { openLibraryWorkId: id.replace(/^ol-/, "") },
    provenance: [
      {
        source: "open_library",
        sourceId: id.replace(/^ol-/, ""),
        sourceUrl: `https://openlibrary.org/works/${id.replace(/^ol-/, "")}`,
        fields: ["title", "authors", "description", "categories"],
        license: OPEN_LIBRARY_LICENSE,
        attribution: OPEN_LIBRARY_ATTRIBUTION,
      },
    ],
    source: "open_library",
    sourceUrl: `https://openlibrary.org/works/${id.replace(/^ol-/, "")}`,
    license: OPEN_LIBRARY_LICENSE,
    attribution: OPEN_LIBRARY_ATTRIBUTION,
    createdAt: "2026-12-17T00:00:00.000Z",
    updatedAt: "2026-12-17T00:00:00.000Z",
    ...overrides,
  };
}

function makeManifest(
  works: readonly Work[],
  options: {
    minPerCategory?: number;
    maxPerCategory?: number;
    maxCategoryShare?: number;
    targetWorks?: number;
    checksum?: string;
  } = {}
): Record<string, unknown> {
  const minPerCategory = options.minPerCategory ?? 1;
  const targetWorks = options.targetWorks ?? works.length;
  const maxCategoryShare = options.maxCategoryShare ?? 0.9;
  const maxPerCategory =
    options.maxPerCategory ?? Math.max(1, Math.floor(targetWorks * maxCategoryShare));
  const countsByCategory = new Map<string, number>();
  for (const work of works) {
    const primary = work.categories[0] ?? "";
    countsByCategory.set(primary, (countsByCategory.get(primary) ?? 0) + 1);
  }
  const categoryCoverage = CATEGORY_SLUGS.map((slug) => {
    const selected = countsByCategory.get(slug) ?? 0;
    return {
      slug,
      label: slug,
      available: selected,
      selected,
      shortfall: Math.max(0, minPerCategory - selected),
    };
  });
  const canonicalBooks = `${JSON.stringify(works, null, 2)}\n`;
  return {
    schemaVersion: 1,
    generatedAt: "2026-12-17T00:00:00.000Z",
    queryPlan: [],
    quota: {
      targetWorks,
      minPerCategory,
      maxPerCategory,
      maxCategoryShare,
      seed: "test",
    },
    counts: {
      discovered: works.length,
      detailRecords: works.length,
      dedupedWorks: works.length,
      eligibleWorks: works.length,
      rejectedWorks: 0,
      selectedWorks: works.length,
    },
    dedupe: {
      inputRecords: works.length,
      outputWorks: works.length,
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
      notMatched: works.length,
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
    categoryCoverage,
    provenance: {
      worksByPrimarySource: { open_library: works.length, google_books: 0 },
      provenanceEntriesBySource: { open_library: works.length, google_books: 0 },
      googleEnrichedWorks: 0,
    },
    uncategorized: { eligibleWorks: 0, selectedWorks: 0 },
    coverage: {
      required: {
        total: works.length,
        valid: works.length,
        withTitle: works.length,
        withValidAuthor: works.length,
        withDescription: works.length,
        withCategoryOrSubject: works.length,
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
        withProvenance: works.length,
        withSourceUrl: works.length,
        withLicense: works.length,
        withAttribution: works.length,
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
      sources: [
        {
          source: "open_library",
          termsUrl: "https://openlibrary.org/developers/api",
          license: OPEN_LIBRARY_LICENSE,
          attribution: OPEN_LIBRARY_ATTRIBUTION,
          fieldsInSnapshot: ["title", "authors"],
          notes: "checked",
        },
      ],
    },
    checksums: {
      algorithm: "sha256",
      booksJsonSha256:
        options.checksum ??
        createHash("sha256").update(canonicalBooks).digest("hex"),
    },
  };
}

function input(
  works: readonly Work[],
  manifestOptions: Parameters<typeof makeManifest>[1] = {}
): { booksJson: string; manifestJson: string } {
  const booksJson = `${JSON.stringify(works, null, 2)}\n`;
  const manifestJson = JSON.stringify(makeManifest(works, manifestOptions), null, 2);
  return { booksJson, manifestJson };
}

describe("validateCatalogSnapshot", () => {
  test("passes a valid snapshot and reports required fields, quotas, and coverage", () => {
    const works = [
      makeWork("ol-OL1W", { categories: ["science"] }),
      makeWork("ol-OL2W", { categories: ["technology"] }),
    ];

    const report = validateCatalogSnapshot(
      input(works, { minPerCategory: 0, maxPerCategory: 2, maxCategoryShare: 1 })
    );

    expect(report.ok).toBe(true);
    expect(report.errors).toEqual([]);
    expect(report.counts).toMatchObject({
      works: 2,
      uniqueIds: 2,
      duplicateIds: 0,
      primaryCategoryCounts: { science: 1, technology: 1 },
    });
    expect(report.quota).toMatchObject({
      withinTarget: true,
      shortfalls: [],
      violations: [],
    });
    expect(report.requiredFields).toMatchObject({
      schemaFailures: 0,
      missingTitle: 0,
      missingAuthors: 0,
      missingDescription: 0,
      missingCategoryOrSubject: 0,
    });
    expect(report.provenance.missingProvenance).toBe(0);
    expect(report.duplicates.duplicateTitleAuthorKeys).toBe(0);
  });

  test("fails duplicate IDs, checksum mismatches, and missing provenance or license", () => {
    const works = [
      makeWork("ol-OL1W"),
      makeWork("ol-OL1W", { title: "Duplicate ID" }),
    ];
    const bad = input(works, { minPerCategory: 0, maxPerCategory: 2, maxCategoryShare: 1 });
    bad.manifestJson = bad.manifestJson.replace(
      /"booksJsonSha256": "[a-f0-9]+"/,
      '"booksJsonSha256": "deadbeef"'
    );
    const noProvenanceWorks = [
      makeWork("ol-OL3W", {
        provenance: [],
        license: undefined,
        attribution: undefined,
      }),
    ];
    const noProvenance = input(noProvenanceWorks, {
      minPerCategory: 0,
      maxPerCategory: 1,
      maxCategoryShare: 1,
    });

    const duplicateReport = validateCatalogSnapshot(bad);
    expect(duplicateReport.ok).toBe(false);
    expect(duplicateReport.errors.join("\n")).toMatch(/duplicate/i);
    expect(duplicateReport.errors.join("\n")).toMatch(/checksum/i);

    const provenanceReport = validateCatalogSnapshot(noProvenance);
    expect(provenanceReport.ok).toBe(false);
    expect(provenanceReport.provenance.missingProvenance).toBe(1);
    expect(provenanceReport.provenance.missingLicense).toBe(1);
    expect(provenanceReport.provenance.missingAttribution).toBe(1);
  });

  test("fails undocumented category shortfalls and cap violations", () => {
    const works = [
      makeWork("ol-OL1W", { categories: ["science"] }),
      makeWork("ol-OL2W", { categories: ["science"] }),
      makeWork("ol-OL3W", { categories: ["science"] }),
    ];
    const fixture = input(works, {
      minPerCategory: 2,
      maxPerCategory: 2,
      maxCategoryShare: 0.5,
      targetWorks: 3,
    });
    const manifest = JSON.parse(fixture.manifestJson) as {
      categoryCoverage: Array<{ slug: string; shortfall: number }>;
    };
    for (const entry of manifest.categoryCoverage) {
      entry.shortfall = 0;
    }
    fixture.manifestJson = JSON.stringify(manifest, null, 2);

    const report = validateCatalogSnapshot(fixture);

    expect(report.ok).toBe(false);
    expect(report.errors.join("\n")).toMatch(/shortfall/i);
    expect(report.errors.join("\n")).toMatch(/cap/i);
  });

  test("rejects malformed JSON and missing licensing check", () => {
    const malformed = validateCatalogSnapshot({
      booksJson: "not json",
      manifestJson: "{}",
    });
    expect(malformed.ok).toBe(false);
    expect(malformed.errors.join("\n")).toMatch(/JSON/i);

    const works = [makeWork("ol-OL1W")];
    const fixture = input(works, {
      minPerCategory: 0,
      maxPerCategory: 1,
      maxCategoryShare: 1,
    });
    const manifest = JSON.parse(fixture.manifestJson) as Record<string, unknown>;
    delete manifest.licensing;
    fixture.manifestJson = JSON.stringify(manifest, null, 2);

    const report = validateCatalogSnapshot(fixture);
    expect(report.ok).toBe(false);
    expect(report.errors.join("\n")).toMatch(/licens/i);
  });
});

describe("committed catalog snapshot", () => {
  test("meets eligibility, quota, uniqueness, provenance, and licensing checks", async () => {
    const catalogDir = resolve(import.meta.dir, "../../../data/catalog");
    const booksJson = await readFile(resolve(catalogDir, "books.json"), "utf8");
    const manifestJson = await readFile(
      resolve(catalogDir, "manifest.json"),
      "utf8"
    );

    const report = validateCatalogSnapshot({ booksJson, manifestJson });

    expect(report.errors).toEqual([]);
    expect(report.ok).toBe(true);
    expect(report.counts.works).toBeGreaterThanOrEqual(1900);
    expect(report.counts.works).toBeLessThanOrEqual(2100);
    expect(report.counts.duplicateIds).toBe(0);
    expect(report.quota.shortfalls).toEqual([]);
    for (const count of Object.values(report.counts.primaryCategoryCounts)) {
      expect(count).toBeGreaterThanOrEqual(100);
    }
    expect(report.requiredFields.schemaFailures).toBe(0);
    expect(report.provenance).toMatchObject({
      missingProvenance: 0,
      missingSourceUrl: 0,
      missingLicense: 0,
      missingAttribution: 0,
    });
    const manifest = JSON.parse(manifestJson) as {
      coverage: { ratings: { popularEligible: number; withRating: number } };
      licensing: { status: string };
      notes?: string[];
    };
    expect(manifest.coverage.ratings.popularEligible).toBeGreaterThan(0);
    expect(manifest.coverage.ratings.withRating).toBeGreaterThan(0);
    expect(manifest.licensing.status).toBe("reviewed");
    expect(manifest.notes?.join(" ")).toMatch(/Eligibility rejections/);
    expect(manifest.notes?.join(" ")).toMatch(/Google Books/);
  });
});
