import { createHash, randomUUID } from "node:crypto";
import {
  mkdir,
  readFile,
  rename,
  unlink,
  writeFile,
} from "node:fs/promises";
import { dirname } from "node:path";
import type { SourceName, Work } from "@semantic-books/schemas";
import type { DedupeStats } from "./dedupe";
import type { EligibilityFailure } from "./eligibility";
import type { CategorySlug } from "./taxonomy";

export interface QueryPlanManifestEntry {
  category: CategorySlug;
  subject?: string;
  q?: string;
  limit: number;
}

export interface EnrichmentStats {
  matchedByIsbn: number;
  matchedByTitleAuthor: number;
  weakMatchesRejected: number;
  notMatched: number;
  upstreamFailures: number;
  skippedAfterUpstreamFailure: number;
}

export interface CategoryCoverageEntry {
  slug: CategorySlug;
  label: string;
  available: number;
  selected: number;
  shortfall: number;
}

export interface EligibilityRejectionEntry {
  workId: string;
  title: string;
  reasons: EligibilityFailure[];
}

export interface EligibilityRejectionSummary {
  total: number;
  byReason: Record<EligibilityFailure, number>;
  items: EligibilityRejectionEntry[];
}

export interface SourceProvenanceSummary {
  worksByPrimarySource: Record<SourceName, number>;
  provenanceEntriesBySource: Record<SourceName, number>;
  googleEnrichedWorks: number;
}

export interface ManifestCounts {
  discovered: number;
  detailRecords: number;
  dedupedWorks: number;
  eligibleWorks: number;
  rejectedWorks: number;
  selectedWorks: number;
}

export interface ManifestQuota {
  targetWorks: number;
  minPerCategory: number;
  maxPerCategory: number;
  maxCategoryShare: number;
  seed: string;
}

export interface SnapshotCoverage {
  required: {
    total: number;
    valid: number;
    withTitle: number;
    withValidAuthor: number;
    withDescription: number;
    withCategoryOrSubject: number;
  };
  optional: {
    subtitle: number;
    publisher: number;
    publishedDate: number;
    publishedYear: number;
    coverUrl: number;
    isbn10: number;
    isbn13: number;
    rating: number;
    ratingsCount: number;
    editions: number;
  };
  provenance: {
    withProvenance: number;
    withSourceUrl: number;
    withLicense: number;
    withAttribution: number;
  };
  ratings: {
    withRating: number;
    withRatingsCount: number;
    withRatingAndCount: number;
    popularEligible: number;
    popularMinRatings: number;
  };
}

export interface SourceLicensingRecord {
  source: SourceName;
  termsUrl: string;
  license: string;
  attribution: string;
  fieldsInSnapshot: string[];
  notes: string;
}

export interface SnapshotLicensing {
  checkedAt: string;
  status: "reviewed";
  sources: SourceLicensingRecord[];
}

export interface IngestionManifestBase {
  schemaVersion: 1;
  generatedAt: string;
  queryPlan: QueryPlanManifestEntry[];
  quota: ManifestQuota;
  counts: ManifestCounts;
  dedupe: DedupeStats;
  enrichment: EnrichmentStats;
  eligibilityRejections: EligibilityRejectionSummary;
  categoryCoverage: CategoryCoverageEntry[];
  provenance: SourceProvenanceSummary;
  uncategorized: {
    eligibleWorks: number;
    selectedWorks: number;
  };
  coverage: SnapshotCoverage;
  licensing: SnapshotLicensing;
  notes: string[];
}

export interface IngestionManifest extends IngestionManifestBase {
  checksums: {
    algorithm: "sha256";
    booksJsonSha256: string;
  };
}

export function sha256Hex(text: string): string {
  return createHash("sha256").update(text).digest("hex");
}

export function serializeWorks(works: readonly Work[]): string {
  return `${JSON.stringify(works, null, 2)}\n`;
}

export function buildManifest(
  base: IngestionManifestBase,
  booksJson: string
): IngestionManifest {
  return {
    ...base,
    checksums: {
      algorithm: "sha256",
      booksJsonSha256: sha256Hex(booksJson),
    },
  };
}

export function serializeManifest(manifest: IngestionManifest): string {
  return `${JSON.stringify(manifest, null, 2)}\n`;
}

export interface WriteSnapshotInput {
  booksPath: string;
  manifestPath: string;
  works: readonly Work[];
  manifest: IngestionManifestBase;
}

export interface WriteSnapshotResult {
  booksJson: string;
  manifestJson: string;
  manifest: IngestionManifest;
  booksSha256: string;
}

export async function writeSnapshotAtomically(
  input: WriteSnapshotInput
): Promise<WriteSnapshotResult> {
  const booksJson = serializeWorks(input.works);
  const manifest = buildManifest(input.manifest, booksJson);
  const manifestJson = serializeManifest(manifest);

  await mkdir(dirname(input.booksPath), { recursive: true });
  await mkdir(dirname(input.manifestPath), { recursive: true });

  const booksTempPath = `${input.booksPath}.tmp-${randomUUID()}`;
  const manifestTempPath = `${input.manifestPath}.tmp-${randomUUID()}`;

  try {
    await writeFile(booksTempPath, booksJson, "utf8");
    await writeFile(manifestTempPath, manifestJson, "utf8");
  } catch (error) {
    await unlink(booksTempPath).catch(() => undefined);
    await unlink(manifestTempPath).catch(() => undefined);
    throw error;
  }

  let previousBooks: string | undefined;
  try {
    previousBooks = await readFile(input.booksPath, "utf8");
  } catch {
    previousBooks = undefined;
  }

  try {
    await rename(booksTempPath, input.booksPath);
  } catch (error) {
    await unlink(booksTempPath).catch(() => undefined);
    await unlink(manifestTempPath).catch(() => undefined);
    throw error;
  }

  try {
    await rename(manifestTempPath, input.manifestPath);
  } catch (error) {
    try {
      if (previousBooks !== undefined) {
        await writeFile(input.booksPath, previousBooks, "utf8");
      } else {
        await unlink(input.booksPath);
      }
    } catch {
      // Best-effort rollback; the original rename error is the useful failure.
    }
    await unlink(manifestTempPath).catch(() => undefined);
    throw error;
  }

  return {
    booksJson,
    manifestJson,
    manifest,
    booksSha256: manifest.checksums.booksJsonSha256,
  };
}
