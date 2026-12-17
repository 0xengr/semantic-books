export type RelevanceGrade = 0 | 1 | 2;
export type DiscoveryIntent =
  | "category"
  | "cross-category"
  | "missing-book-alternative";

export interface GradedJudgment {
  workId: string;
  grade: RelevanceGrade;
}

export interface DiscoveryQuery {
  id: string;
  query: string;
  intent: DiscoveryIntent;
  categories: string[];
  missingTitle?: string;
  notes: string;
  judgments: GradedJudgment[];
}

export interface ExactLookup {
  id: string;
  kind: "title" | "isbn" | "author";
  query: string;
  variant?: string;
  isbnForm?: "isbn10" | "isbn13";
  expectedWorkId?: string;
  expectedAuthor?: string;
  expectedWorkIds?: string[];
}

export interface SimilarSeed {
  id: string;
  sourceWorkId: string;
  notes: string;
  neighbors: GradedJudgment[];
}

export interface EvalSetChange {
  revision: number;
  date: string;
  reason: string;
}

export interface EvalSet {
  schemaVersion: 1;
  revision: number;
  frozen: true;
  frozenAt: string;
  snapshot: {
    path: string;
    workCount: number;
    sha256: string;
  };
  changeLog: EvalSetChange[];
  discoveryQueries: DiscoveryQuery[];
  exactLookups: ExactLookup[];
  similarSeeds: SimilarSeed[];
}

export class EvalSetValidationError extends Error {
  readonly issues: string[];

  constructor(issues: string[]) {
    super(`Invalid evaluation set:\n- ${issues.join("\n- ")}`);
    this.name = "EvalSetValidationError";
    this.issues = issues;
  }
}

const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
const SHA256_PATTERN = /^[0-9a-f]{64}$/;

export function parseEvalSet(raw: unknown): EvalSet {
  const issues: string[] = [];
  const root = readRecord(raw, "eval set", issues);
  if (root === null) {
    throw new EvalSetValidationError(issues);
  }

  const schemaVersion = readNumber(root, "schemaVersion", "eval set", issues);
  if (schemaVersion !== 1) {
    issues.push("eval set.schemaVersion must be 1");
  }

  const revision = readInteger(root, "revision", "eval set", issues, 1);
  const frozen = readBoolean(root, "frozen", "eval set", issues);
  if (!frozen) {
    issues.push("eval set.frozen must be true once the set is committed");
  }

  const frozenAt = readString(root, "frozenAt", "eval set", issues);
  if (frozenAt !== null && !isValidDate(frozenAt)) {
    issues.push("eval set.frozenAt must be a valid YYYY-MM-DD date");
  }

  const snapshot = parseSnapshot(root.snapshot, issues);
  const changeLog = parseChangeLog(root.changeLog, issues);
  if (revision !== null && revision > 1) {
    const hasRevisionEntry = changeLog.some(
      (entry) => entry.revision === revision
    );
    if (!hasRevisionEntry) {
      issues.push(
        `eval set.changeLog must record a reason for revision ${revision}`
      );
    }
  }

  const discoveryQueries = parseDiscoveryQueries(
    root.discoveryQueries,
    issues
  );
  const exactLookups = parseExactLookups(root.exactLookups, issues);
  const similarSeeds = parseSimilarSeeds(root.similarSeeds, issues);

  if (issues.length > 0) {
    throw new EvalSetValidationError(issues);
  }

  return {
    schemaVersion: 1,
    revision: revision ?? 1,
    frozen: true,
    frozenAt: frozenAt ?? "",
    snapshot: snapshot ?? { path: "", workCount: 0, sha256: "" },
    changeLog,
    discoveryQueries,
    exactLookups,
    similarSeeds,
  };
}

function parseSnapshot(
  value: unknown,
  issues: string[]
): EvalSet["snapshot"] | null {
  const record = readRecord(value, "eval set.snapshot", issues);
  if (record === null) {
    return null;
  }
  const path = readString(record, "path", "eval set.snapshot", issues);
  const workCount = readInteger(
    record,
    "workCount",
    "eval set.snapshot",
    issues,
    1
  );
  const sha256 = readString(record, "sha256", "eval set.snapshot", issues);
  if (sha256 !== null && !SHA256_PATTERN.test(sha256)) {
    issues.push("eval set.snapshot.sha256 must be a 64-character hex digest");
  }
  if (path === null || workCount === null || sha256 === null) {
    return null;
  }
  return { path, workCount, sha256 };
}

function parseChangeLog(value: unknown, issues: string[]): EvalSetChange[] {
  if (!Array.isArray(value)) {
    issues.push("eval set.changeLog must be an array");
    return [];
  }
  const entries: EvalSetChange[] = [];
  const seenRevisions = new Set<number>();
  value.forEach((item, index) => {
    const path = `eval set.changeLog[${index}]`;
    const record = readRecord(item, path, issues);
    if (record === null) {
      return;
    }
    const entryRevision = readInteger(record, "revision", path, issues, 2);
    const date = readString(record, "date", path, issues);
    const reason = readString(record, "reason", path, issues);
    if (date !== null && !isValidDate(date)) {
      issues.push(`${path}.date must be a valid YYYY-MM-DD date`);
    }
    if (entryRevision !== null) {
      if (seenRevisions.has(entryRevision)) {
        issues.push(`${path} has duplicate revision ${entryRevision}`);
      }
      seenRevisions.add(entryRevision);
    }
    if (entryRevision !== null && date !== null && reason !== null) {
      entries.push({ revision: entryRevision, date, reason });
    }
  });
  return entries;
}

function parseDiscoveryQueries(
  value: unknown,
  issues: string[]
): DiscoveryQuery[] {
  if (!Array.isArray(value)) {
    issues.push("eval set.discoveryQueries must be an array");
    return [];
  }
  const queries: DiscoveryQuery[] = [];
  const seenIds = new Set<string>();

  value.forEach((item, index) => {
    const path = `eval set.discoveryQueries[${index}]`;
    const record = readRecord(item, path, issues);
    if (record === null) {
      return;
    }
    const id = readUniqueId(record, path, seenIds, issues);
    const query = readString(record, "query", path, issues);
    if (query !== null && query.length > 300) {
      issues.push(`${path}.query must be at most 300 characters`);
    }
    const intent = readString(record, "intent", path, issues);
    if (
      intent !== null &&
      intent !== "category" &&
      intent !== "cross-category" &&
      intent !== "missing-book-alternative"
    ) {
      issues.push(`${path}.intent is not a supported discovery intent`);
    }
    const categories = readStringArray(
      record,
      "categories",
      path,
      issues,
      1
    );
    const notes = readString(record, "notes", path, issues);

    const hasMissingTitle = record.missingTitle !== undefined;
    let missingTitle: string | undefined;
    if (intent === "missing-book-alternative") {
      missingTitle = readString(record, "missingTitle", path, issues) ?? undefined;
    } else if (hasMissingTitle) {
      issues.push(`${path}.missingTitle is only valid for missing-book scenarios`);
    }

    const judgments = parseJudgments(record.judgments, path, issues, {
      min: 3,
      max: 5,
      allowZero: true,
    });

    if (
      id !== null &&
      query !== null &&
      intent !== null &&
      categories !== null &&
      notes !== null &&
      judgments !== null &&
      (intent !== "missing-book-alternative" || missingTitle !== undefined)
    ) {
      queries.push({
        id,
        query,
        intent: intent as DiscoveryIntent,
        categories,
        ...(missingTitle !== undefined ? { missingTitle } : {}),
        notes,
        judgments: judgments as GradedJudgment[],
      });
    }
  });

  return queries;
}

function parseExactLookups(value: unknown, issues: string[]): ExactLookup[] {
  if (!Array.isArray(value)) {
    issues.push("eval set.exactLookups must be an array");
    return [];
  }
  const lookups: ExactLookup[] = [];
  const seenIds = new Set<string>();

  value.forEach((item, index) => {
    const path = `eval set.exactLookups[${index}]`;
    const record = readRecord(item, path, issues);
    if (record === null) {
      return;
    }
    const id = readUniqueId(record, path, seenIds, issues);
    const kind = readString(record, "kind", path, issues);
    const query = readString(record, "query", path, issues);

    if (kind === "title") {
      const variant = readString(record, "variant", path, issues);
      const expectedWorkId = readString(record, "expectedWorkId", path, issues);
      if (id && variant && query && expectedWorkId) {
        lookups.push({ id, kind, query, variant, expectedWorkId });
      }
      return;
    }

    if (kind === "isbn") {
      const isbnForm = readString(record, "isbnForm", path, issues);
      const expectedWorkId = readString(record, "expectedWorkId", path, issues);
      if (isbnForm !== "isbn10" && isbnForm !== "isbn13") {
        issues.push(`${path}.isbnForm must be isbn10 or isbn13`);
        return;
      }
      if (id && query && expectedWorkId) {
        lookups.push({ id, kind, query, isbnForm, expectedWorkId });
      }
      return;
    }

    if (kind === "author") {
      const expectedAuthor = readString(record, "expectedAuthor", path, issues);
      const expectedWorkIds = readStringArray(
        record,
        "expectedWorkIds",
        path,
        issues,
        1
      );
      if (id && query && expectedAuthor && expectedWorkIds) {
        lookups.push({
          id,
          kind,
          query,
          expectedAuthor,
          expectedWorkIds,
        });
      }
      return;
    }

    issues.push(`${path}.kind must be title, isbn, or author`);
  });

  return lookups;
}

function parseSimilarSeeds(value: unknown, issues: string[]): SimilarSeed[] {
  if (!Array.isArray(value)) {
    issues.push("eval set.similarSeeds must be an array");
    return [];
  }
  const seeds: SimilarSeed[] = [];
  const seenIds = new Set<string>();

  value.forEach((item, index) => {
    const path = `eval set.similarSeeds[${index}]`;
    const record = readRecord(item, path, issues);
    if (record === null) {
      return;
    }
    const id = readUniqueId(record, path, seenIds, issues);
    const sourceWorkId = readString(record, "sourceWorkId", path, issues);
    const notes = readString(record, "notes", path, issues);
    const neighbors = parseJudgments(record.neighbors, path, issues, {
      min: 3,
      max: 5,
      allowZero: false,
    });

    if (neighbors !== null && sourceWorkId !== null) {
      for (const neighbor of neighbors) {
        if (neighbor.workId === sourceWorkId) {
          issues.push(`${path}.neighbors must not include the source work`);
        }
      }
    }

    if (id && sourceWorkId && notes && neighbors) {
      seeds.push({
        id,
        sourceWorkId,
        notes,
        neighbors,
      });
    }
  });

  return seeds;
}

function parseJudgments(
  value: unknown,
  path: string,
  issues: string[],
  options: { min: number; max: number; allowZero: boolean }
): GradedJudgment[] | null {
  if (!Array.isArray(value)) {
    issues.push(`${path}.judgments/neighbors must be an array`);
    return null;
  }
  if (value.length < options.min || value.length > options.max) {
    issues.push(
      `${path} must contain between ${options.min} and ${options.max} graded works`
    );
  }
  const judgments: GradedJudgment[] = [];
  const seenWorkIds = new Set<string>();

  value.forEach((item, index) => {
    const itemPath = `${path}[${index}]`;
    const record = readRecord(item, itemPath, issues);
    if (record === null) {
      return;
    }
    const workId = readString(record, "workId", itemPath, issues);
    const grade = readNumber(record, "grade", itemPath, issues);
    const allowedGrades = options.allowZero ? [0, 1, 2] : [1, 2];
    if (grade !== null && !allowedGrades.includes(grade)) {
      issues.push(
        `${itemPath}.grade must be ${allowedGrades.join(", ")}`
      );
    }
    if (workId !== null) {
      if (seenWorkIds.has(workId)) {
        issues.push(`${itemPath} repeats workId ${workId}`);
      }
      seenWorkIds.add(workId);
    }
    if (
      workId !== null &&
      grade !== null &&
      allowedGrades.includes(grade)
    ) {
      judgments.push({
        workId,
        grade: grade as RelevanceGrade,
      });
    }
  });

  return judgments;
}

function readUniqueId(
  record: Record<string, unknown>,
  path: string,
  seenIds: Set<string>,
  issues: string[]
): string | null {
  const id = readString(record, "id", path, issues);
  if (id === null) {
    return null;
  }
  if (seenIds.has(id)) {
    issues.push(`${path}.id duplicate id ${id}`);
    return null;
  }
  seenIds.add(id);
  return id;
}

function readRecord(
  value: unknown,
  path: string,
  issues: string[]
): Record<string, unknown> | null {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    issues.push(`${path} must be an object`);
    return null;
  }
  return value as Record<string, unknown>;
}

function readString(
  record: Record<string, unknown>,
  key: string,
  path: string,
  issues: string[]
): string | null {
  const value = record[key];
  if (typeof value !== "string" || value.trim() === "") {
    issues.push(`${path}.${key} must be a non-empty string`);
    return null;
  }
  return value;
}

function readNumber(
  record: Record<string, unknown>,
  key: string,
  path: string,
  issues: string[]
): number | null {
  const value = record[key];
  if (typeof value !== "number" || !Number.isFinite(value)) {
    issues.push(`${path}.${key} must be a number`);
    return null;
  }
  return value;
}

function readInteger(
  record: Record<string, unknown>,
  key: string,
  path: string,
  issues: string[],
  minimum: number
): number | null {
  const value = readNumber(record, key, path, issues);
  if (value === null) {
    return null;
  }
  if (!Number.isInteger(value) || value < minimum) {
    issues.push(`${path}.${key} must be an integer >= ${minimum}`);
    return null;
  }
  return value;
}

function readBoolean(
  record: Record<string, unknown>,
  key: string,
  path: string,
  issues: string[]
): boolean | null {
  const value = record[key];
  if (typeof value !== "boolean") {
    issues.push(`${path}.${key} must be a boolean`);
    return null;
  }
  return value;
}

function readStringArray(
  record: Record<string, unknown>,
  key: string,
  path: string,
  issues: string[],
  minLength: number
): string[] | null {
  const value = record[key];
  if (!Array.isArray(value) || value.length < minLength) {
    issues.push(
      `${path}.${key} must be an array with at least ${minLength} item(s)`
    );
    return null;
  }
  const result: string[] = [];
  value.forEach((item, index) => {
    if (typeof item !== "string" || item.trim() === "") {
      issues.push(`${path}.${key}[${index}] must be a non-empty string`);
      return;
    }
    result.push(item);
  });
  return result.length === value.length ? result : null;
}

function isValidDate(value: string): boolean {
  if (!DATE_PATTERN.test(value)) {
    return false;
  }
  return !Number.isNaN(Date.parse(`${value}T00:00:00Z`));
}
