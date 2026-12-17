import type {
  Edition,
  Provenance,
  WorkIdentifiers,
} from "@semantic-books/schemas";
import {
  createWorkId,
  normalizeAuthorKey,
  normalizeOpenLibraryWorkId,
  normalizeTitleKey,
} from "./ids";
import type { NormalizedWorkDraft } from "./normalize";

export type DedupedWork = NormalizedWorkDraft & { id: string };

export type DedupeLevel =
  | "isbn13"
  | "isbn10"
  | "open_library_work_id"
  | "title_author";

export type DedupeDecisionLevel = DedupeLevel | "new";

export type DedupeConflictReason =
  | "conflicting_authors"
  | "conflicting_identifiers";

export interface DedupeDecision {
  recordIndex: number;
  level: DedupeDecisionLevel;
  merged: boolean;
  conflictRejected: boolean;
  conflictReasons: DedupeConflictReason[];
}

export interface DedupeStats {
  inputRecords: number;
  outputWorks: number;
  mergedRecords: number;
  matchesByLevel: Record<DedupeLevel, number>;
  conflictsRejected: number;
}

export interface DedupeResult {
  works: DedupedWork[];
  decisions: DedupeDecision[];
  stats: DedupeStats;
}

const LEVEL_ORDER: readonly DedupeLevel[] = [
  "isbn13",
  "isbn10",
  "open_library_work_id",
  "title_author",
];

const LEVEL_PRIORITY: Record<DedupeLevel, number> = {
  isbn13: 0,
  isbn10: 1,
  open_library_work_id: 2,
  title_author: 3,
};

type LevelKeyMap = Record<DedupeLevel, Set<string>>;

interface RecordKeys {
  isbn13: string[];
  isbn10: string[];
  open_library_work_id: string[];
  title_author: string[];
}

interface Cluster {
  id: number;
  firstIndex: number;
  recordIndexes: number[];
  keys: LevelKeyMap;
  identifiers: WorkIdentifiers;
  authorKeys: Set<string>;
}

type KeyIndex = Map<string, Set<number>>;
type LevelIndexes = Record<DedupeLevel, KeyIndex>;

export function dedupeWorks(
  records: readonly NormalizedWorkDraft[]
): DedupeResult {
  const clusters = new Map<number, Cluster>();
  const indexes: LevelIndexes = {
    isbn13: new Map(),
    isbn10: new Map(),
    open_library_work_id: new Map(),
    title_author: new Map(),
  };
  const decisions: DedupeDecision[] = [];
  let nextClusterId = 0;

  for (const [recordIndex, record] of records.entries()) {
    const recordKeys = extractRecordKeys(record);
    const recordIdentifiers = normalizeIdentifiers(record.identifiers);
    const recordAuthorKeys = authorKeysOf(record.authors);
    const matches = findMatchingClusters(recordKeys, indexes);
    const candidates = [...matches.entries()]
      .map(([clusterId, level]) => {
        const cluster = clusters.get(clusterId);
        if (cluster === undefined) {
          throw new Error(`Missing cluster ${clusterId}`);
        }
        return { cluster, level };
      })
      .sort(
        (left, right) =>
          LEVEL_PRIORITY[left.level] - LEVEL_PRIORITY[right.level] ||
          left.cluster.firstIndex - right.cluster.firstIndex ||
          left.cluster.id - right.cluster.id
      );

    const selectedCandidates: typeof candidates = [];
    const rejectedReasons = new Set<DedupeConflictReason>();

    for (const candidate of candidates) {
      let conflict = conflictReasonsForRecord(
        recordAuthorKeys,
        recordIdentifiers,
        candidate.cluster
      );
      if (conflict.length === 0) {
        for (const selected of selectedCandidates) {
          const clusterConflict = conflictReasonsBetweenClusters(
            selected.cluster,
            candidate.cluster
          );
          if (clusterConflict.length > 0) {
            conflict = clusterConflict;
            break;
          }
        }
      }
      if (conflict.length > 0) {
        for (const reason of conflict) {
          rejectedReasons.add(reason);
        }
        continue;
      }
      selectedCandidates.push(candidate);
    }

    const conflictReasons = sortConflictReasons(rejectedReasons);
    const conflictRejected = conflictReasons.length > 0;

    if (selectedCandidates.length === 0) {
      const cluster = createCluster(
        nextClusterId,
        recordIndex,
        recordKeys,
        recordIdentifiers,
        recordAuthorKeys
      );
      nextClusterId += 1;
      clusters.set(cluster.id, cluster);
      for (const level of LEVEL_ORDER) {
        for (const key of cluster.keys[level]) {
          addToIndex(indexes[level], key, cluster.id);
        }
      }
      decisions.push({
        recordIndex,
        level: "new",
        merged: false,
        conflictRejected,
        conflictReasons,
      });
      continue;
    }

    const target = selectPrimaryCluster(selectedCandidates);
    for (const candidate of selectedCandidates) {
      if (candidate.cluster.id !== target.id) {
        absorbCluster(target, candidate.cluster, clusters, indexes);
      }
    }
    attachRecordToCluster(
      target,
      recordIndex,
      recordKeys,
      recordIdentifiers,
      recordAuthorKeys,
      indexes
    );

    const bestLevel = selectedCandidates[0]!.level;
    decisions.push({
      recordIndex,
      level: bestLevel,
      merged: true,
      conflictRejected,
      conflictReasons,
    });
  }

  const matchesByLevel: Record<DedupeLevel, number> = {
    isbn13: 0,
    isbn10: 0,
    open_library_work_id: 0,
    title_author: 0,
  };
  for (const decision of decisions) {
    if (decision.merged && decision.level !== "new") {
      matchesByLevel[decision.level] += 1;
    }
  }

  const works = [...clusters.values()]
    .sort(
      (left, right) =>
        left.firstIndex - right.firstIndex || left.id - right.id
    )
    .map((cluster) => finalizeCluster(records, cluster));

  return {
    works,
    decisions,
    stats: {
      inputRecords: records.length,
      outputWorks: works.length,
      mergedRecords: records.length - works.length,
      matchesByLevel,
      conflictsRejected: decisions.filter(
        (decision) => decision.conflictRejected
      ).length,
    },
  };
}

function extractRecordKeys(record: NormalizedWorkDraft): RecordKeys {
  const titleKey = normalizeTitleKey(record.title);
  const authorKey = normalizeAuthorKey(record.authors[0] ?? "");
  const titleAuthorKeys =
    titleKey !== "" && authorKey !== ""
      ? [`${titleKey}\u0000${authorKey}`]
      : [];

  const openLibraryIdRaw = record.identifiers.openLibraryWorkId?.trim();
  const openLibraryWorkIds =
    openLibraryIdRaw !== undefined && openLibraryIdRaw !== ""
      ? [
          normalizeOpenLibraryWorkId(openLibraryIdRaw) ??
            openLibraryIdRaw.toUpperCase(),
        ]
      : [];

  return {
    isbn13: uniqueNonEmptyStrings(record.isbn13),
    isbn10: uniqueNonEmptyStrings(record.isbn10),
    open_library_work_id: openLibraryWorkIds,
    title_author: titleAuthorKeys,
  };
}

function findMatchingClusters(
  recordKeys: RecordKeys,
  indexes: LevelIndexes
): Map<number, DedupeLevel> {
  const matches = new Map<number, DedupeLevel>();
  for (const level of LEVEL_ORDER) {
    for (const key of recordKeys[level]) {
      for (const clusterId of indexes[level].get(key) ?? []) {
        if (!matches.has(clusterId)) {
          matches.set(clusterId, level);
        }
      }
    }
  }
  return matches;
}

function createCluster(
  id: number,
  recordIndex: number,
  recordKeys: RecordKeys,
  identifiers: WorkIdentifiers,
  authorKeys: Set<string>
): Cluster {
  return {
    id,
    firstIndex: recordIndex,
    recordIndexes: [recordIndex],
    keys: {
      isbn13: new Set(recordKeys.isbn13),
      isbn10: new Set(recordKeys.isbn10),
      open_library_work_id: new Set(recordKeys.open_library_work_id),
      title_author: new Set(recordKeys.title_author),
    },
    identifiers: mergeIdentifierData({}, identifiers),
    authorKeys: new Set(authorKeys),
  };
}

function selectPrimaryCluster(
  candidates: readonly { cluster: Cluster; level: DedupeLevel }[]
): Cluster {
  return candidates
    .map((candidate) => candidate.cluster)
    .reduce((best, current) => {
      if (current.firstIndex < best.firstIndex) {
        return current;
      }
      if (current.firstIndex === best.firstIndex && current.id < best.id) {
        return current;
      }
      return best;
    });
}

function absorbCluster(
  target: Cluster,
  other: Cluster,
  clusters: Map<number, Cluster>,
  indexes: LevelIndexes
): void {
  target.firstIndex = Math.min(target.firstIndex, other.firstIndex);
  target.recordIndexes.push(...other.recordIndexes);
  for (const level of LEVEL_ORDER) {
    for (const key of other.keys[level]) {
      target.keys[level].add(key);
      removeFromIndex(indexes[level], key, other.id);
      addToIndex(indexes[level], key, target.id);
    }
  }
  target.identifiers = mergeIdentifierData(
    target.identifiers,
    other.identifiers
  );
  for (const key of other.authorKeys) {
    target.authorKeys.add(key);
  }
  clusters.delete(other.id);
}

function attachRecordToCluster(
  cluster: Cluster,
  recordIndex: number,
  recordKeys: RecordKeys,
  identifiers: WorkIdentifiers,
  authorKeys: Set<string>,
  indexes: LevelIndexes
): void {
  cluster.firstIndex = Math.min(cluster.firstIndex, recordIndex);
  cluster.recordIndexes.push(recordIndex);
  for (const level of LEVEL_ORDER) {
    for (const key of recordKeys[level]) {
      cluster.keys[level].add(key);
      addToIndex(indexes[level], key, cluster.id);
    }
  }
  cluster.identifiers = mergeIdentifierData(cluster.identifiers, identifiers);
  for (const key of authorKeys) {
    cluster.authorKeys.add(key);
  }
}

function addToIndex(index: KeyIndex, key: string, clusterId: number): void {
  let ids = index.get(key);
  if (ids === undefined) {
    ids = new Set();
    index.set(key, ids);
  }
  ids.add(clusterId);
}

function removeFromIndex(index: KeyIndex, key: string, clusterId: number): void {
  const ids = index.get(key);
  if (ids === undefined) {
    return;
  }
  ids.delete(clusterId);
  if (ids.size === 0) {
    index.delete(key);
  }
}

function normalizeIdentifiers(identifiers: WorkIdentifiers): WorkIdentifiers {
  const openLibraryRaw = identifiers.openLibraryWorkId?.trim();
  const openLibraryWorkId =
    openLibraryRaw === undefined || openLibraryRaw === ""
      ? undefined
      : normalizeOpenLibraryWorkId(openLibraryRaw) ?? openLibraryRaw;
  const googleBooksIdRaw = identifiers.googleBooksId?.trim();
  const googleBooksId =
    googleBooksIdRaw === undefined || googleBooksIdRaw === ""
      ? undefined
      : googleBooksIdRaw;
  const internetArchiveRaw = identifiers.internetArchiveId?.trim();
  const internetArchiveId =
    internetArchiveRaw === undefined || internetArchiveRaw === ""
      ? undefined
      : internetArchiveRaw;
  return {
    ...(openLibraryWorkId !== undefined ? { openLibraryWorkId } : {}),
    ...(googleBooksId !== undefined ? { googleBooksId } : {}),
    ...(internetArchiveId !== undefined ? { internetArchiveId } : {}),
  };
}

function authorKeysOf(authors: readonly string[]): Set<string> {
  const keys = new Set<string>();
  for (const author of authors) {
    const key = normalizeAuthorKey(author);
    if (key !== "") {
      keys.add(key);
    }
  }
  return keys;
}

function authorsConflict(
  left: ReadonlySet<string>,
  right: ReadonlySet<string>
): boolean {
  if (left.size === 0 || right.size === 0) {
    return false;
  }
  for (const key of left) {
    if (right.has(key)) {
      return false;
    }
  }
  return true;
}

function identifiersConflict(
  left: WorkIdentifiers,
  right: WorkIdentifiers
): boolean {
  return (
    identifiersDiffer(left.openLibraryWorkId, right.openLibraryWorkId) ||
    identifiersDiffer(left.googleBooksId, right.googleBooksId) ||
    identifiersDiffer(left.internetArchiveId, right.internetArchiveId)
  );
}

function identifiersDiffer(
  left: string | undefined,
  right: string | undefined
): boolean {
  return left !== undefined && right !== undefined && left !== right;
}

function mergeIdentifierData(
  left: WorkIdentifiers,
  right: WorkIdentifiers
): WorkIdentifiers {
  const openLibraryWorkId = left.openLibraryWorkId ?? right.openLibraryWorkId;
  const googleBooksId = left.googleBooksId ?? right.googleBooksId;
  const internetArchiveId = left.internetArchiveId ?? right.internetArchiveId;
  return {
    ...(openLibraryWorkId !== undefined ? { openLibraryWorkId } : {}),
    ...(googleBooksId !== undefined ? { googleBooksId } : {}),
    ...(internetArchiveId !== undefined ? { internetArchiveId } : {}),
  };
}

function conflictReasonsForRecord(
  recordAuthorKeys: ReadonlySet<string>,
  recordIdentifiers: WorkIdentifiers,
  cluster: Cluster
): DedupeConflictReason[] {
  const reasons: DedupeConflictReason[] = [];
  if (authorsConflict(recordAuthorKeys, cluster.authorKeys)) {
    reasons.push("conflicting_authors");
  }
  if (identifiersConflict(recordIdentifiers, cluster.identifiers)) {
    reasons.push("conflicting_identifiers");
  }
  return reasons;
}

function conflictReasonsBetweenClusters(
  left: Cluster,
  right: Cluster
): DedupeConflictReason[] {
  const reasons: DedupeConflictReason[] = [];
  if (authorsConflict(left.authorKeys, right.authorKeys)) {
    reasons.push("conflicting_authors");
  }
  if (identifiersConflict(left.identifiers, right.identifiers)) {
    reasons.push("conflicting_identifiers");
  }
  return reasons;
}

function sortConflictReasons(
  reasons: ReadonlySet<DedupeConflictReason>
): DedupeConflictReason[] {
  const ordered: DedupeConflictReason[] = [];
  if (reasons.has("conflicting_authors")) {
    ordered.push("conflicting_authors");
  }
  if (reasons.has("conflicting_identifiers")) {
    ordered.push("conflicting_identifiers");
  }
  return ordered;
}

function finalizeCluster(
  records: readonly NormalizedWorkDraft[],
  cluster: Cluster
): DedupedWork {
  const ordered = cluster.recordIndexes
    .map((index) => ({ record: records[index]!, index }))
    .sort(
      (left, right) =>
        sourcePriority(left.record.source) -
          sourcePriority(right.record.source) ||
        left.index - right.index
    )
    .map((entry) => entry.record);

  const merged = mergeRecords(ordered);
  const id = createWorkId({
    openLibraryWorkId: merged.identifiers.openLibraryWorkId,
    title: merged.title,
    authors: merged.authors,
  });
  return { ...merged, id };
}

function mergeRecords(ordered: readonly NormalizedWorkDraft[]): NormalizedWorkDraft {
  const records = ordered;
  return {
    title: firstNonEmptyString(records.map((record) => record.title)) ?? "",
    subtitle: firstNonEmptyString(records.map((record) => record.subtitle)),
    authors: mergeUniqueStrings(
      records.flatMap((record) => record.authors)
    ),
    description:
      firstNonEmptyString(records.map((record) => record.description)) ?? "",
    categories: mergeUniqueStrings(
      records.flatMap((record) => record.categories)
    ).slice(0, 3),
    subjects: mergeUniqueStrings(
      records.flatMap((record) => record.subjects)
    ),
    keywords: mergeUniqueStrings(
      records.flatMap((record) => record.keywords)
    ),
    publisher: firstNonEmptyString(
      records.map((record) => record.publisher)
    ),
    publishedDate: firstNonEmptyString(
      records.map((record) => record.publishedDate)
    ),
    publishedYear: firstDefinedNumber(
      records.map((record) => record.publishedYear)
    ),
    isbn10: mergeUniqueStrings(records.flatMap((record) => record.isbn10)),
    isbn13: mergeUniqueStrings(records.flatMap((record) => record.isbn13)),
    language: firstNonEmptyString(records.map((record) => record.language)) ?? "en",
    coverUrl: firstNonEmptyString(records.map((record) => record.coverUrl)),
    rating: pickPreferringGoogle(records, (record) => record.rating),
    ratingsCount: pickPreferringGoogle(
      records,
      (record) => record.ratingsCount
    ),
    editions: mergeEditions(records.flatMap((record) => record.editions)),
    identifiers: mergeIdentifiers(records.map((record) => record.identifiers)),
    provenance: mergeProvenance(
      records.flatMap((record) => record.provenance)
    ),
    source: firstNonEmptyString(records.map((record) => record.source)) ?? "open_library",
    sourceUrl: firstNonEmptyString(
      records.map((record) => record.sourceUrl)
    ),
    license: firstNonEmptyString(records.map((record) => record.license)),
    attribution: firstNonEmptyString(
      records.map((record) => record.attribution)
    ),
  };
}

function sourcePriority(source: string): number {
  if (source === "open_library") {
    return 0;
  }
  if (source === "google_books") {
    return 1;
  }
  return 2;
}

function uniqueNonEmptyStrings(values: readonly string[]): string[] {
  const result: string[] = [];
  const seen = new Set<string>();
  for (const value of values) {
    const trimmed = value.trim();
    if (trimmed === "" || seen.has(trimmed)) {
      continue;
    }
    seen.add(trimmed);
    result.push(trimmed);
  }
  return result;
}

function mergeUniqueStrings(values: readonly string[]): string[] {
  const result: string[] = [];
  const seen = new Set<string>();
  for (const value of values) {
    const trimmed = value.trim();
    if (trimmed === "") {
      continue;
    }
    const key = trimmed.toLowerCase();
    if (seen.has(key)) {
      continue;
    }
    seen.add(key);
    result.push(trimmed);
  }
  return result;
}

function firstNonEmptyString(
  values: readonly (string | undefined)[]
): string | undefined {
  for (const value of values) {
    if (typeof value === "string" && value.trim() !== "") {
      return value;
    }
  }
  return undefined;
}

function firstDefinedNumber(
  values: readonly (number | undefined)[]
): number | undefined {
  for (const value of values) {
    if (value !== undefined) {
      return value;
    }
  }
  return undefined;
}

function pickPreferringGoogle<T>(
  records: readonly NormalizedWorkDraft[],
  getter: (record: NormalizedWorkDraft) => T | undefined
): T | undefined {
  for (const record of records) {
    if (record.source === "google_books") {
      const value = getter(record);
      if (value !== undefined) {
        return value;
      }
    }
  }
  for (const record of records) {
    const value = getter(record);
    if (value !== undefined) {
      return value;
    }
  }
  return undefined;
}

function mergeEditions(editions: readonly Edition[]): Edition[] {
  const result: Edition[] = [];
  const seen = new Set<string>();
  for (const edition of editions) {
    const key = `${edition.source}\u0000${edition.editionId}`;
    if (seen.has(key)) {
      continue;
    }
    seen.add(key);
    result.push(edition);
  }
  return result;
}

function mergeIdentifiers(identifiers: readonly WorkIdentifiers[]): WorkIdentifiers {
  const openLibraryWorkId = firstNonEmptyString(
    identifiers.map((identifier) => identifier.openLibraryWorkId)
  );
  const googleBooksId = firstNonEmptyString(
    identifiers.map((identifier) => identifier.googleBooksId)
  );
  const internetArchiveId = firstNonEmptyString(
    identifiers.map((identifier) => identifier.internetArchiveId)
  );
  return {
    ...(openLibraryWorkId !== undefined ? { openLibraryWorkId } : {}),
    ...(googleBooksId !== undefined ? { googleBooksId } : {}),
    ...(internetArchiveId !== undefined ? { internetArchiveId } : {}),
  };
}

function mergeProvenance(entries: readonly Provenance[]): Provenance[] {
  const result: Provenance[] = [];
  const seen = new Set<string>();
  for (const entry of entries) {
    const key = [
      entry.source,
      entry.sourceId,
      entry.sourceUrl ?? "",
      entry.fields.join(","),
      entry.license ?? "",
      entry.attribution ?? "",
    ].join("\u0000");
    if (seen.has(key)) {
      continue;
    }
    seen.add(key);
    result.push(entry);
  }
  return result;
}
