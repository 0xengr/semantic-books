import { createHash } from "node:crypto";
import { WorkSchema, type SourceName, type Work } from "@semantic-books/schemas";
import { dedupeWorks, type DedupedWork } from "./dedupe";
import {
  ELIGIBILITY_FAILURE_REASONS,
  checkEligibility,
  type EligibilityFailure,
} from "./eligibility";
import type {
  GoogleBooksVolume,
  GoogleBooksVolumesResponse,
  GoogleBooksLookupOptions,
} from "./google-books";
import {
  normalizeAuthorKey,
  normalizeOpenLibraryWorkId,
  normalizeTitleKey,
} from "./ids";
import type {
  CategoryCoverageEntry,
  EligibilityRejectionEntry,
  EnrichmentStats,
  IngestionManifestBase,
  ManifestQuota,
  QueryPlanManifestEntry,
  SnapshotCoverage,
  SnapshotLicensing,
  SourceLicensingRecord,
  SourceProvenanceSummary,
} from "./manifest";
import {
  GOOGLE_BOOKS_ATTRIBUTION,
  GOOGLE_BOOKS_LICENSE,
  GOOGLE_BOOKS_TERMS_URL,
  OPEN_LIBRARY_ATTRIBUTION,
  OPEN_LIBRARY_LICENSE,
  OPEN_LIBRARY_TERMS_URL,
  SOURCE_TERMS_CHECK_DATE,
} from "./licensing";
import {
  cleanDescription,
  normalizeGoogleBooksVolume,
  normalizeOpenLibraryRecord,
  type NormalizedWorkDraft,
} from "./normalize";
import type {
  OpenLibraryEdition,
  OpenLibraryEditionsParams,
  OpenLibraryEditionsResponse,
  OpenLibrarySearchDoc,
  OpenLibrarySearchParams,
  OpenLibrarySearchResponse,
  OpenLibraryWork,
} from "./open-library";
import {
  CATEGORY_LABELS,
  CATEGORY_SLUGS,
  type CategorySlug,
} from "./taxonomy";

export interface GoogleBooksSource {
  lookupByIsbn(
    isbn: string,
    options?: GoogleBooksLookupOptions
  ): Promise<GoogleBooksVolumesResponse>;
  lookupByTitleAuthor(
    title: string,
    author: string,
    options?: GoogleBooksLookupOptions
  ): Promise<GoogleBooksVolumesResponse>;
}

export interface QuotaConfig {
  targetWorks: number;
  minPerCategory: number;
  maxCategoryShare: number;
  maxPerCategory?: number;
  seed: string;
}

export type ResolvedQuotaConfig = ManifestQuota;

export const DEFAULT_QUOTA_CONFIG: QuotaConfig = {
  targetWorks: 2000,
  minPerCategory: 100,
  maxCategoryShare: 0.12,
  seed: "book-discovery-mvp-v1",
};

export interface QuotaSelectionResult {
  works: DedupedWork[];
  stats: {
    config: ResolvedQuotaConfig;
    categoryCoverage: CategoryCoverageEntry[];
    uncategorized: {
      eligibleWorks: number;
      selectedWorks: number;
    };
    selectedWorks: number;
  };
}

export interface EnrichmentResult {
  works: DedupedWork[];
  stats: EnrichmentStats;
}

export function resolveQuotaConfig(
  config: Partial<QuotaConfig> = {}
): ResolvedQuotaConfig {
  const targetWorks =
    config.targetWorks ?? DEFAULT_QUOTA_CONFIG.targetWorks;
  const minPerCategory =
    config.minPerCategory ?? DEFAULT_QUOTA_CONFIG.minPerCategory;
  const maxCategoryShare =
    config.maxCategoryShare ?? DEFAULT_QUOTA_CONFIG.maxCategoryShare;
  const seed = config.seed ?? DEFAULT_QUOTA_CONFIG.seed;
  const maxPerCategory =
    config.maxPerCategory ??
    Math.max(1, Math.floor(targetWorks * maxCategoryShare));

  return {
    targetWorks,
    minPerCategory,
    maxPerCategory,
    maxCategoryShare,
    seed,
  };
}

export function selectByQuota(
  works: readonly DedupedWork[],
  configInput: Partial<QuotaConfig> = {}
): QuotaSelectionResult {
  const config = resolveQuotaConfig(configInput);
  const buckets = new Map<CategorySlug, DedupedWork[]>(
    CATEGORY_SLUGS.map((slug) => [slug, []])
  );
  const uncategorized: DedupedWork[] = [];

  for (const work of works) {
    const primary = work.categories[0];
    if (
      primary !== undefined &&
      (CATEGORY_SLUGS as readonly string[]).includes(primary)
    ) {
      buckets.get(primary as CategorySlug)!.push(work);
    } else {
      uncategorized.push(work);
    }
  }

  for (const slug of CATEGORY_SLUGS) {
    buckets.set(slug, orderCandidates(buckets.get(slug)!, config.seed));
  }
  const orderedUncategorized = orderCandidates(uncategorized, config.seed);

  const selected: DedupedWork[] = [];
  const selectedIds = new Set<string>();
  const pointers = new Map<CategorySlug, number>(
    CATEGORY_SLUGS.map((slug) => [slug, 0])
  );
  const selectedCounts = new Map<CategorySlug, number>(
    CATEGORY_SLUGS.map((slug) => [slug, 0])
  );

  const takeFromCategory = (slug: CategorySlug): boolean => {
    if (selected.length >= config.targetWorks) {
      return false;
    }
    if ((selectedCounts.get(slug) ?? 0) >= config.maxPerCategory) {
      return false;
    }
    const bucket = buckets.get(slug)!;
    let pointer = pointers.get(slug) ?? 0;
    while (pointer < bucket.length) {
      const work = bucket[pointer]!;
      pointer += 1;
      if (selectedIds.has(work.id)) {
        continue;
      }
      pointers.set(slug, pointer);
      selectedCounts.set(slug, (selectedCounts.get(slug) ?? 0) + 1);
      selected.push(work);
      selectedIds.add(work.id);
      return true;
    }
    pointers.set(slug, pointer);
    return false;
  };

  const floorTarget = Math.min(
    config.minPerCategory,
    config.maxPerCategory
  );
  for (const slug of CATEGORY_SLUGS) {
    while (
      (selectedCounts.get(slug) ?? 0) < floorTarget &&
      selected.length < config.targetWorks
    ) {
      if (!takeFromCategory(slug)) {
        break;
      }
    }
  }

  let added = true;
  while (selected.length < config.targetWorks && added) {
    added = false;
    for (const slug of CATEGORY_SLUGS) {
      if (selected.length >= config.targetWorks) {
        break;
      }
      if (takeFromCategory(slug)) {
        added = true;
      }
    }
  }

  let uncategorizedSelected = 0;
  if (selected.length < config.targetWorks) {
    for (const work of orderedUncategorized) {
      if (selected.length >= config.targetWorks) {
        break;
      }
      if (selectedIds.has(work.id)) {
        continue;
      }
      selected.push(work);
      selectedIds.add(work.id);
      uncategorizedSelected += 1;
    }
  }

  const selectedWorks = [...selected].sort((left, right) =>
    compareStrings(left.id, right.id)
  );
  const categoryCoverage: CategoryCoverageEntry[] = CATEGORY_SLUGS.map(
    (slug) => {
      const available = buckets.get(slug)!.length;
      const selectedCount = selectedCounts.get(slug) ?? 0;
      return {
        slug,
        label: CATEGORY_LABELS[slug],
        available,
        selected: selectedCount,
        shortfall: Math.max(0, config.minPerCategory - selectedCount),
      };
    }
  );

  return {
    works: selectedWorks,
    stats: {
      config,
      categoryCoverage,
      uncategorized: {
        eligibleWorks: uncategorized.length,
        selectedWorks: uncategorizedSelected,
      },
      selectedWorks: selectedWorks.length,
    },
  };
}

export async function enrichWorksWithGoogleBooks(
  works: readonly DedupedWork[],
  googleBooks: GoogleBooksSource
): Promise<EnrichmentResult> {
  const results: DedupedWork[] = [];
  const stats: EnrichmentStats = {
    matchedByIsbn: 0,
    matchedByTitleAuthor: 0,
    weakMatchesRejected: 0,
    notMatched: 0,
    upstreamFailures: 0,
    skippedAfterUpstreamFailure: 0,
  };
  let upstreamFailed = false;

  for (const work of works) {
    if (upstreamFailed) {
      stats.skippedAfterUpstreamFailure += 1;
      results.push(work);
      continue;
    }

    let selected:
      | {
          draft: NormalizedWorkDraft;
          method: "isbn" | "title_author";
        }
      | undefined;
    let rejectedWeakMatch = false;

    const isbnCandidates: string[] = [];
    const firstIsbn13 = work.isbn13.find((value) => value.trim() !== "");
    if (firstIsbn13 !== undefined) {
      isbnCandidates.push(firstIsbn13.trim());
    }
    const firstIsbn10 = work.isbn10.find((value) => value.trim() !== "");
    if (
      firstIsbn10 !== undefined &&
      !isbnCandidates.includes(firstIsbn10.trim())
    ) {
      isbnCandidates.push(firstIsbn10.trim());
    }

    try {
      for (const isbn of isbnCandidates) {
        const response = await googleBooks.lookupByIsbn(isbn);
        const items = response.items ?? [];
        const match = findStrongGoogleBooksMatch(work, items);
        if (match !== undefined) {
          selected = { draft: match, method: "isbn" };
          break;
        }
        if (items.length > 0) {
          rejectedWeakMatch = true;
        }
      }

      if (
        selected === undefined &&
        work.title.trim() !== "" &&
        (work.authors[0]?.trim() ?? "") !== ""
      ) {
        const response = await googleBooks.lookupByTitleAuthor(
          work.title,
          work.authors[0]!
        );
        const items = response.items ?? [];
        const match = findStrongGoogleBooksMatch(work, items);
        if (match !== undefined) {
          selected = { draft: match, method: "title_author" };
        } else if (items.length > 0) {
          rejectedWeakMatch = true;
        }
      }
    } catch {
      stats.upstreamFailures += 1;
      upstreamFailed = true;
      results.push(work);
      continue;
    }

    if (rejectedWeakMatch) {
      stats.weakMatchesRejected += 1;
    }

    if (selected === undefined) {
      stats.notMatched += 1;
      results.push(work);
      continue;
    }

    if (selected.method === "isbn") {
      stats.matchedByIsbn += 1;
    } else {
      stats.matchedByTitleAuthor += 1;
    }
    results.push(applyGoogleBooksEnrichment(work, selected.draft));
  }

  return { works: results, stats };
}

function findStrongGoogleBooksMatch(
  work: DedupedWork,
  items: readonly GoogleBooksVolume[]
): NormalizedWorkDraft | undefined {
  for (const volume of items) {
    const draft = normalizeGoogleBooksVolume(volume);
    if (isStrongGoogleBooksMatch(work, draft)) {
      return draft;
    }
  }
  return undefined;
}

function isStrongGoogleBooksMatch(
  work: DedupedWork,
  googleDraft: NormalizedWorkDraft
): boolean {
  const workTitle = normalizeTitleKey(work.title);
  const googleTitle = normalizeTitleKey(googleDraft.title);
  if (workTitle === "" || googleTitle === "" || workTitle !== googleTitle) {
    return false;
  }

  const workAuthors = new Set(
    work.authors
      .map((author) => normalizeAuthorKey(author))
      .filter((key) => key !== "")
  );
  if (workAuthors.size === 0) {
    return false;
  }
  const googleAuthors = googleDraft.authors
    .map((author) => normalizeAuthorKey(author))
    .filter((key) => key !== "");
  return googleAuthors.some((author) => workAuthors.has(author));
}

function applyGoogleBooksEnrichment(
  work: DedupedWork,
  googleDraft: NormalizedWorkDraft
): DedupedWork {
  const contributedFields: string[] = [];

  let description = work.description;
  if (
    description.trim() === "" &&
    googleDraft.description.trim() !== ""
  ) {
    description = googleDraft.description;
    contributedFields.push("description");
  }

  let categories = work.categories;
  if (categories.length === 0 && googleDraft.categories.length > 0) {
    categories = googleDraft.categories.slice(0, 3);
    contributedFields.push("categories");
  }

  let subjects = work.subjects;
  if (subjects.length === 0 && googleDraft.subjects.length > 0) {
    subjects = googleDraft.subjects;
    contributedFields.push("subjects");
  }

  let keywords = work.keywords;
  if (keywords.length === 0 && googleDraft.keywords.length > 0) {
    keywords = googleDraft.keywords;
    contributedFields.push("keywords");
  }

  let publisher = work.publisher;
  if (
    (publisher === undefined || publisher.trim() === "") &&
    googleDraft.publisher !== undefined
  ) {
    publisher = googleDraft.publisher;
    contributedFields.push("publisher");
  }

  let publishedDate = work.publishedDate;
  if (
    (publishedDate === undefined || publishedDate.trim() === "") &&
    googleDraft.publishedDate !== undefined
  ) {
    publishedDate = googleDraft.publishedDate;
    contributedFields.push("publishedDate");
  }

  let publishedYear = work.publishedYear;
  if (publishedYear === undefined && googleDraft.publishedYear !== undefined) {
    publishedYear = googleDraft.publishedYear;
    contributedFields.push("publishedYear");
  }

  let isbn10 = work.isbn10;
  if (isbn10.length === 0 && googleDraft.isbn10.length > 0) {
    isbn10 = googleDraft.isbn10;
    contributedFields.push("isbn10");
  }

  let isbn13 = work.isbn13;
  if (isbn13.length === 0 && googleDraft.isbn13.length > 0) {
    isbn13 = googleDraft.isbn13;
    contributedFields.push("isbn13");
  }

  let language = work.language;
  if (
    language.trim() === "" &&
    googleDraft.language.trim() !== ""
  ) {
    language = googleDraft.language;
    contributedFields.push("language");
  }

  let coverUrl = work.coverUrl;
  if (
    (coverUrl === undefined || coverUrl.trim() === "") &&
    googleDraft.coverUrl !== undefined
  ) {
    coverUrl = googleDraft.coverUrl;
    contributedFields.push("coverUrl");
  }

  let rating = work.rating;
  if (googleDraft.rating !== undefined) {
    rating = googleDraft.rating;
    contributedFields.push("rating");
  }

  let ratingsCount = work.ratingsCount;
  if (googleDraft.ratingsCount !== undefined) {
    ratingsCount = googleDraft.ratingsCount;
    contributedFields.push("ratingsCount");
  }

  const identifiers = { ...work.identifiers };
  if (
    identifiers.googleBooksId === undefined &&
    googleDraft.identifiers.googleBooksId !== undefined
  ) {
    identifiers.googleBooksId = googleDraft.identifiers.googleBooksId;
    contributedFields.push("googleBooksId");
  }

  const provenance = [...work.provenance];
  if (contributedFields.length > 0) {
    const googleProvenance = googleDraft.provenance.find(
      (entry) => entry.source === "google_books"
    );
    const sourceId =
      identifiers.googleBooksId ?? googleProvenance?.sourceId;
    if (sourceId !== undefined) {
      const sourceUrl =
        googleProvenance?.sourceUrl ?? googleDraft.sourceUrl;
      provenance.push({
        source: "google_books",
        sourceId,
        ...(sourceUrl !== undefined ? { sourceUrl } : {}),
        ...(googleProvenance?.license !== undefined
          ? { license: googleProvenance.license }
          : {}),
        ...(googleProvenance?.attribution !== undefined
          ? { attribution: googleProvenance.attribution }
          : {}),
        fields: contributedFields,
      });
    }
  }

  return {
    ...work,
    description,
    categories,
    subjects,
    keywords,
    publisher,
    publishedDate,
    publishedYear,
    isbn10,
    isbn13,
    language,
    coverUrl,
    rating,
    ratingsCount,
    identifiers,
    provenance,
  };
}

function orderCandidates(
  works: readonly DedupedWork[],
  seed: string
): DedupedWork[] {
  const rated: DedupedWork[] = [];
  const midList: DedupedWork[] = [];
  for (const work of works) {
    if (hasRatingSignal(work)) {
      rated.push(work);
    } else {
      midList.push(work);
    }
  }

  const sortCandidates = (list: readonly DedupedWork[]): DedupedWork[] =>
    [...list].sort((left, right) => {
      const leftHash = selectionHash(seed, left.id);
      const rightHash = selectionHash(seed, right.id);
      if (leftHash !== rightHash) {
        return compareStrings(leftHash, rightHash);
      }
      return compareStrings(left.id, right.id);
    });

  const ratedSorted = sortCandidates(rated);
  const midListSorted = sortCandidates(midList);
  const result: DedupedWork[] = [];
  let ratedIndex = 0;
  let midListIndex = 0;
  while (
    ratedIndex < ratedSorted.length ||
    midListIndex < midListSorted.length
  ) {
    if (ratedIndex < ratedSorted.length) {
      result.push(ratedSorted[ratedIndex]!);
      ratedIndex += 1;
    }
    if (midListIndex < midListSorted.length) {
      result.push(midListSorted[midListIndex]!);
      midListIndex += 1;
    }
  }
  return result;
}

function hasRatingSignal(work: DedupedWork): boolean {
  return work.rating !== undefined && (work.ratingsCount ?? 0) > 0;
}

function selectionHash(seed: string, id: string): string {
  return createHash("sha256").update(`${seed}\u0000${id}`).digest("hex");
}

function compareStrings(left: string, right: string): number {
  if (left < right) {
    return -1;
  }
  if (left > right) {
    return 1;
  }
  return 0;
}

export const DEFAULT_SNAPSHOT_TIMESTAMP = "1970-01-01T00:00:00.000Z";
export const DEFAULT_DISCOVERY_LIMIT = 150;
export const DEFAULT_EDITIONS_LIMIT = 50;

export interface QueryPlanEntry {
  category: CategorySlug;
  subject?: string;
  q?: string;
  limit: number;
}

const CURATED_QUERY_PLAN: readonly QueryPlanEntry[] = [
  { category: "technology", subject: "Technology", limit: 600 },
  { category: "science", subject: "Physics", limit: 120 },
  { category: "science", subject: "Biology", limit: 120 },
  { category: "science", subject: "Chemistry", limit: 100 },
  { category: "science", subject: "Astronomy", limit: 80 },
  { category: "science", subject: "Evolution", limit: 80 },
  { category: "science", subject: "Ecology", limit: 80 },
  { category: "science", subject: "Neuroscience", limit: 80 },
  { category: "mathematics", subject: "Mathematics", limit: 600 },
  { category: "fiction", subject: "Fiction", limit: 180 },
  { category: "fantasy", subject: "Fantasy", limit: 450 },
  { category: "mystery", subject: "Mystery", limit: 400 },
  { category: "history", subject: "History", limit: 400 },
  { category: "philosophy", subject: "Philosophy", limit: 450 },
  { category: "psychology", subject: "Psychology", limit: 400 },
  { category: "business", subject: "Business", limit: 300 },
  { category: "economics", subject: "Economics", limit: 400 },
  { category: "economics", subject: "Economic history", limit: 100 },
  { category: "economics", subject: "Microeconomics", limit: 100 },
  { category: "economics", subject: "Macroeconomics", limit: 100 },
  { category: "biography", subject: "Biography", limit: 280 },
  { category: "self-improvement", subject: "Self-improvement", limit: 250 },
  { category: "literature", subject: "Literature", limit: 350 },
  { category: "poetry", subject: "Poetry", limit: 240 },
];

export const DEFAULT_INGESTION_QUERY_PLAN: readonly QueryPlanEntry[] =
  CURATED_QUERY_PLAN;

export interface OpenLibrarySource {
  searchWorks(
    params: OpenLibrarySearchParams
  ): Promise<OpenLibrarySearchResponse>;
  getWork(workId: string): Promise<OpenLibraryWork>;
  getWorkEditions?(
    workId: string,
    params?: OpenLibraryEditionsParams
  ): Promise<OpenLibraryEditionsResponse>;
}

export type IngestionDetailPolicy = "always" | "search_first";

export interface IngestCatalogOptions {
  openLibrary: OpenLibrarySource;
  googleBooks: GoogleBooksSource;
  queryPlan?: readonly QueryPlanEntry[];
  quota?: Partial<QuotaConfig>;
  timestamp?: string;
  detailPolicy?: IngestionDetailPolicy;
}

export interface IngestionRunResult {
  works: Work[];
  manifest: IngestionManifestBase;
}

export async function ingestCatalog(
  options: IngestCatalogOptions
): Promise<IngestionRunResult> {
  const queryPlan = options.queryPlan ?? DEFAULT_INGESTION_QUERY_PLAN;
  const searchDocsByWorkId = new Map<string, OpenLibrarySearchDoc>();
  let discovered = 0;

  for (const entry of queryPlan) {
    const params: OpenLibrarySearchParams = { limit: entry.limit };
    if (entry.subject?.trim()) {
      params.subject = entry.subject.trim();
    }
    if (entry.q?.trim()) {
      params.q = entry.q.trim();
    }
    if (params.subject === undefined && params.q === undefined) {
      throw new Error(
        `Query plan entry for ${entry.category} requires subject or q`
      );
    }

    const response = await options.openLibrary.searchWorks(params);
    const docs = response.docs ?? [];
    discovered += docs.length;
    for (const doc of docs) {
      const workId = normalizeOpenLibraryWorkId(doc.key ?? "");
      if (workId === undefined) {
        continue;
      }
      if (!searchDocsByWorkId.has(workId)) {
        searchDocsByWorkId.set(workId, doc);
      }
    }
  }

  const detailPolicy = options.detailPolicy ?? "always";
  const targetWorks = resolveQuotaConfig(options.quota).targetWorks;
  const completeSearchCount = [...searchDocsByWorkId.values()].filter(
    hasCompleteSearchMetadata
  ).length;
  const skipIncompleteDetails =
    detailPolicy === "search_first" && completeSearchCount >= targetWorks;
  const drafts: NormalizedWorkDraft[] = [];
  for (const [workId, searchDoc] of searchDocsByWorkId) {
    let work: OpenLibraryWork | undefined;
    let editions: readonly OpenLibraryEdition[] = [];
    const usesSearchMetadata =
      detailPolicy === "search_first" &&
      (hasCompleteSearchMetadata(searchDoc) || skipIncompleteDetails);
    if (!usesSearchMetadata) {
      work = await options.openLibrary.getWork(workId);
      if (detailPolicy === "always") {
        const editionsResponse = await options.openLibrary.getWorkEditions?.(
          workId,
          { limit: DEFAULT_EDITIONS_LIMIT }
        );
        editions = editionsResponse?.entries ?? [];
      }
    }
    if (detailPolicy === "search_first") {
      editions = editionsFromSearchKeys(searchDoc.edition_key);
    }
    drafts.push(
      normalizeOpenLibraryRecord({
        search: searchDoc,
        work,
        editions,
      })
    );
  }

  const dedupe = dedupeWorks(drafts);
  const enrichment = await enrichWorksWithGoogleBooks(
    dedupe.works,
    options.googleBooks
  );

  const byReason = Object.fromEntries(
    ELIGIBILITY_FAILURE_REASONS.map((reason) => [reason, 0])
  ) as Record<EligibilityFailure, number>;
  const rejectionItems: EligibilityRejectionEntry[] = [];
  const eligibleWorks: DedupedWork[] = [];

  for (const work of enrichment.works) {
    const result = checkEligibility({
      title: work.title,
      authors: work.authors,
      description: work.description,
      categories: work.categories,
      subjects: work.subjects,
    });
    if (result.eligible) {
      eligibleWorks.push(work);
      continue;
    }
    for (const reason of result.failures) {
      byReason[reason] += 1;
    }
    rejectionItems.push({
      workId: work.id,
      title: work.title,
      reasons: [...result.failures],
    });
  }
  rejectionItems.sort(
    (left, right) =>
      compareStrings(left.workId, right.workId) ||
      compareStrings(left.title, right.title)
  );

  const selection = selectByQuota(eligibleWorks, options.quota);
  const timestamp = normalizeTimestamp(
    options.timestamp ?? DEFAULT_SNAPSHOT_TIMESTAMP
  );
  const works: Work[] = selection.works.map((work) =>
    WorkSchema.parse({
      ...work,
      createdAt: timestamp,
      updatedAt: timestamp,
    })
  );

  const queryPlanManifest: QueryPlanManifestEntry[] = queryPlan.map(
    (entry) => ({
      category: entry.category,
      ...(entry.subject !== undefined ? { subject: entry.subject } : {}),
      ...(entry.q !== undefined ? { q: entry.q } : {}),
      limit: entry.limit,
    })
  );

  const manifest: IngestionManifestBase = {
    schemaVersion: 1,
    generatedAt: timestamp,
    queryPlan: queryPlanManifest,
    quota: selection.stats.config,
    counts: {
      discovered,
      detailRecords: drafts.length,
      dedupedWorks: dedupe.works.length,
      eligibleWorks: eligibleWorks.length,
      rejectedWorks: rejectionItems.length,
      selectedWorks: works.length,
    },
    dedupe: dedupe.stats,
    enrichment: enrichment.stats,
    eligibilityRejections: {
      total: rejectionItems.length,
      byReason,
      items: rejectionItems,
    },
    categoryCoverage: selection.stats.categoryCoverage,
    provenance: summarizeProvenance(works),
    uncategorized: {
      eligibleWorks: selection.stats.uncategorized.eligibleWorks,
      selectedWorks: selection.stats.uncategorized.selectedWorks,
    },
    coverage: summarizeCoverage(works),
    licensing: summarizeLicensing(works),
    notes: buildSnapshotNotes({
      selectedWorks: works.length,
      eligibleWorks: eligibleWorks.length,
      config: selection.stats.config,
      categoryCoverage: selection.stats.categoryCoverage,
      rejectionItems,
      byReason,
      enrichment: enrichment.stats,
    }),
  };

  return { works, manifest };
}

export interface IngestionFixtureData {
  searches?: Record<string, OpenLibrarySearchDoc[]>;
  works?: Record<string, OpenLibraryWork>;
  editions?: Record<string, OpenLibraryEdition[]>;
  googleBooks?: {
    byIsbn?: Record<string, GoogleBooksVolume[]>;
    byTitleAuthor?: Record<string, GoogleBooksVolume[]>;
  };
}

export function createFixtureSources(fixture: IngestionFixtureData): {
  openLibrary: OpenLibrarySource;
  googleBooks: GoogleBooksSource;
} {
  const openLibrary: OpenLibrarySource = {
    async searchWorks(params) {
      const key = params.subject ?? params.q ?? "";
      const docs = fixture.searches?.[key] ?? [];
      return { numFound: docs.length, start: 0, docs };
    },
    async getWork(workId) {
      const work =
        fixture.works?.[workId] ?? fixture.works?.[`/works/${workId}`];
      if (work === undefined) {
        throw new Error(`Fixture missing Open Library work: ${workId}`);
      }
      return work;
    },
    async getWorkEditions(workId) {
      const entries =
        fixture.editions?.[workId] ??
        fixture.editions?.[`/works/${workId}`] ??
        [];
      return { size: entries.length, entries };
    },
  };

  const googleBooks: GoogleBooksSource = {
    async lookupByIsbn(isbn) {
      const items =
        fixture.googleBooks?.byIsbn?.[isbn] ??
        fixture.googleBooks?.byIsbn?.[isbn.replace(/[\s-]/g, "")] ??
        [];
      return { totalItems: items.length, items };
    },
    async lookupByTitleAuthor(title, author) {
      const rawKey = `${title}|${author}`;
      const normalizedKey = `${normalizeTitleKey(title)}|${normalizeAuthorKey(author)}`;
      const items =
        fixture.googleBooks?.byTitleAuthor?.[rawKey] ??
        fixture.googleBooks?.byTitleAuthor?.[normalizedKey] ??
        [];
      return { totalItems: items.length, items };
    },
  };

  return { openLibrary, googleBooks };
}

function normalizeTimestamp(value: string): string {
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) {
    throw new Error(`Invalid ingestion timestamp: ${value}`);
  }
  return parsed.toISOString();
}

function hasCompleteSearchMetadata(doc: OpenLibrarySearchDoc): boolean {
  if ((doc.title?.trim() ?? "") === "") {
    return false;
  }
  if (!(doc.author_name ?? []).some((author) => author.trim() !== "")) {
    return false;
  }
  if (!(doc.subject ?? []).some((subject) => subject.trim() !== "")) {
    return false;
  }
  return cleanDescription(doc.description) !== "";
}

function editionsFromSearchKeys(
  editionKeys: readonly string[] | undefined
): OpenLibraryEdition[] {
  const result: OpenLibraryEdition[] = [];
  const seen = new Set<string>();
  for (const raw of editionKeys ?? []) {
    const trimmed = raw.trim();
    if (trimmed === "" || seen.has(trimmed)) {
      continue;
    }
    seen.add(trimmed);
    const key = trimmed.startsWith("/books/")
      ? trimmed
      : `/books/${trimmed.replace(/^\/+/, "")}`;
    result.push({ key });
    if (result.length >= DEFAULT_EDITIONS_LIMIT) {
      break;
    }
  }
  return result;
}

const POPULAR_MIN_RATINGS = 10;

function buildSnapshotNotes(input: {
  selectedWorks: number;
  eligibleWorks: number;
  config: ResolvedQuotaConfig;
  categoryCoverage: readonly CategoryCoverageEntry[];
  rejectionItems: readonly EligibilityRejectionEntry[];
  byReason: Record<EligibilityFailure, number>;
  enrichment: EnrichmentStats;
}): string[] {
  const notes: string[] = [];
  const shortfallEntries = input.categoryCoverage.filter(
    (entry) => entry.shortfall > 0
  );
  const maxSelected = Math.max(
    0,
    ...input.categoryCoverage.map((entry) => entry.selected)
  );
  const maxShare =
    input.selectedWorks > 0 ? maxSelected / input.selectedWorks : 0;
  notes.push(
    `Quota: selected ${input.selectedWorks} of ${input.eligibleWorks} eligible works across 15 categories; floor ${input.config.minPerCategory}, max category share ${(input.config.maxCategoryShare * 100).toFixed(1)}% (observed ${(maxShare * 100).toFixed(1)}%).`
  );
  if (shortfallEntries.length > 0) {
    notes.push(
      `Category shortfalls documented: ${shortfallEntries.length} (${shortfallEntries
        .map((entry) => `${entry.slug} ${entry.shortfall}`)
        .join(", ")}); quotas were not padded with ineligible or unrelated titles.`
    );
  } else {
    notes.push(
      "Category shortfalls documented: 0; all 15 primary categories met the quota floor."
    );
  }
  if (input.rejectionItems.length > 0) {
    const reasonSummary = (
      Object.entries(input.byReason) as Array<[EligibilityFailure, number]>
    )
      .filter(([, count]) => count > 0)
      .sort((left, right) => right[1] - left[1] || compareStrings(left[0], right[0]))
      .map(([reason, count]) => `${reason}: ${count}`)
      .join(", ");
    notes.push(
      `Eligibility rejections: ${input.rejectionItems.length} (${reasonSummary}); ineligible records stay out of the snapshot rather than being padded into quota slots.`
    );
  }
  if (input.enrichment.upstreamFailures > 0) {
    notes.push(
      `Enrichment: Google Books aborted after ${input.enrichment.upstreamFailures} upstream failure(s); ${input.enrichment.skippedAfterUpstreamFailure} works were processed from Open Library metadata only (see enrichment stats).`
    );
  }
  return notes;
}

function summarizeCoverage(works: readonly Work[]): SnapshotCoverage {
  const coverage: SnapshotCoverage = {
    required: {
      total: works.length,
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
      popularMinRatings: POPULAR_MIN_RATINGS,
    },
  };

  for (const work of works) {
    const hasTitle = work.title.trim() !== "";
    const hasValidAuthor = work.authors.some(
      (author) => author.trim() !== ""
    );
    const hasDescription = work.description.trim() !== "";
    const hasCategoryOrSubject =
      work.categories.some((category) => category.trim() !== "") ||
      work.subjects.some((subject) => subject.trim() !== "");
    if (hasTitle) coverage.required.withTitle += 1;
    if (hasValidAuthor) coverage.required.withValidAuthor += 1;
    if (hasDescription) coverage.required.withDescription += 1;
    if (hasCategoryOrSubject) coverage.required.withCategoryOrSubject += 1;
    if (
      hasTitle &&
      hasValidAuthor &&
      hasDescription &&
      hasCategoryOrSubject
    ) {
      coverage.required.valid += 1;
    }

    if (work.subtitle !== undefined) coverage.optional.subtitle += 1;
    if (work.publisher !== undefined) coverage.optional.publisher += 1;
    if (work.publishedDate !== undefined) coverage.optional.publishedDate += 1;
    if (work.publishedYear !== undefined) coverage.optional.publishedYear += 1;
    if (work.coverUrl !== undefined) coverage.optional.coverUrl += 1;
    if (work.isbn10.length > 0) coverage.optional.isbn10 += 1;
    if (work.isbn13.length > 0) coverage.optional.isbn13 += 1;
    if (work.rating !== undefined) {
      coverage.optional.rating += 1;
      coverage.ratings.withRating += 1;
    }
    if (work.ratingsCount !== undefined) {
      coverage.optional.ratingsCount += 1;
      coverage.ratings.withRatingsCount += 1;
    }
    if (work.rating !== undefined && work.ratingsCount !== undefined) {
      coverage.ratings.withRatingAndCount += 1;
    }
    if (
      work.rating !== undefined &&
      (work.ratingsCount ?? 0) >= POPULAR_MIN_RATINGS
    ) {
      coverage.ratings.popularEligible += 1;
    }
    if (work.editions.length > 0) coverage.optional.editions += 1;

    if (work.provenance.length > 0) coverage.provenance.withProvenance += 1;
    if (work.sourceUrl !== undefined) coverage.provenance.withSourceUrl += 1;
    if (work.license !== undefined) coverage.provenance.withLicense += 1;
    if (work.attribution !== undefined) {
      coverage.provenance.withAttribution += 1;
    }
  }

  return coverage;
}

function summarizeLicensing(works: readonly Work[]): SnapshotLicensing {
  const fieldsBySource: Record<SourceName, Set<string>> = {
    open_library: new Set<string>(),
    google_books: new Set<string>(),
  };
  for (const work of works) {
    for (const entry of work.provenance) {
      const target = fieldsBySource[entry.source];
      for (const field of entry.fields) {
        target.add(field);
      }
    }
  }

  const toRecord = (
    source: SourceName,
    termsUrl: string,
    license: string,
    attribution: string,
    notes: string
  ): SourceLicensingRecord => ({
    source,
    termsUrl,
    license,
    attribution,
    fieldsInSnapshot: [...fieldsBySource[source]].sort(compareStrings),
    notes,
  });

  return {
    checkedAt: SOURCE_TERMS_CHECK_DATE,
    status: "reviewed",
    sources: [
      toRecord(
        "open_library",
        OPEN_LIBRARY_TERMS_URL,
        OPEN_LIBRARY_LICENSE,
        OPEN_LIBRARY_ATTRIBUTION,
        "Fetched only through documented JSON APIs with caching and rate limiting; committed snapshot contains normalized metadata and attribution, not raw responses."
      ),
      toRecord(
        "google_books",
        GOOGLE_BOOKS_TERMS_URL,
        GOOGLE_BOOKS_LICENSE,
        GOOGLE_BOOKS_ATTRIBUTION,
        "Fetched only through the documented Volumes API; stored fields are normalized metadata with attribution (no cover binaries or full text). Fields are listed only when present in this snapshot."
      ),
    ],
  };
}

function summarizeProvenance(
  works: readonly Work[]
): SourceProvenanceSummary {
  const worksByPrimarySource: Record<SourceName, number> = {
    open_library: 0,
    google_books: 0,
  };
  const provenanceEntriesBySource: Record<SourceName, number> = {
    open_library: 0,
    google_books: 0,
  };
  let googleEnrichedWorks = 0;

  for (const work of works) {
    if (work.source === "open_library" || work.source === "google_books") {
      worksByPrimarySource[work.source] += 1;
    }
    let hasGoogleProvenance = false;
    for (const entry of work.provenance) {
      if (entry.source === "open_library" || entry.source === "google_books") {
        provenanceEntriesBySource[entry.source] += 1;
      }
      if (entry.source === "google_books") {
        hasGoogleProvenance = true;
      }
    }
    if (hasGoogleProvenance) {
      googleEnrichedWorks += 1;
    }
  }

  return {
    worksByPrimarySource,
    provenanceEntriesBySource,
    googleEnrichedWorks,
  };
}
