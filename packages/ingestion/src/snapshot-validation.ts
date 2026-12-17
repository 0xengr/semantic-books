import { WorkSchema, type Work } from "@semantic-books/schemas";
import { sha256Hex } from "./manifest";
import { normalizeAuthorKey, normalizeTitleKey } from "./ids";
import { CATEGORY_SLUGS } from "./taxonomy";

export interface ValidateSnapshotInput {
  booksJson: string;
  manifestJson: string;
}

export interface ValidateSnapshotOptions {
  targetToleranceRatio?: number;
}

export interface SnapshotValidationReport {
  ok: boolean;
  errors: string[];
  warnings: string[];
  counts: {
    works: number;
    uniqueIds: number;
    duplicateIds: number;
    primaryCategoryCounts: Record<string, number>;
    uncategorized: number;
    maxPrimaryCategoryCount: number;
    maxPrimaryCategoryShare: number;
  };
  quota: {
    targetWorks: number | null;
    minPerCategory: number | null;
    maxPerCategory: number | null;
    maxCategoryShare: number | null;
    withinTarget: boolean;
    shortfalls: string[];
    violations: string[];
  };
  requiredFields: {
    schemaFailures: number;
    missingTitle: number;
    missingAuthors: number;
    missingDescription: number;
    missingCategoryOrSubject: number;
  };
  provenance: {
    missingProvenance: number;
    missingSourceUrl: number;
    missingLicense: number;
    missingAttribution: number;
    missingProvenanceFieldList: number;
  };
  duplicates: {
    duplicateTitleAuthorKeys: number;
    duplicateIsbn13Keys: number;
    duplicateIsbn10Keys: number;
  };
}

const CATEGORY_SET = new Set<string>(CATEGORY_SLUGS);

export function validateCatalogSnapshot(
  input: ValidateSnapshotInput,
  options: ValidateSnapshotOptions = {}
): SnapshotValidationReport {
  const errors: string[] = [];
  const warnings: string[] = [];
  const violations: string[] = [];

  let parsedBooks: unknown;
  try {
    parsedBooks = JSON.parse(input.booksJson);
  } catch (error) {
    errors.push(
      `Invalid JSON in books.json: ${error instanceof Error ? error.message : String(error)}`
    );
  }
  let parsedManifest: unknown;
  try {
    parsedManifest = JSON.parse(input.manifestJson);
  } catch (error) {
    errors.push(
      `Invalid JSON in manifest.json: ${error instanceof Error ? error.message : String(error)}`
    );
  }

  const manifest =
    typeof parsedManifest === "object" && parsedManifest !== null
      ? (parsedManifest as Record<string, unknown>)
      : undefined;
  if (parsedManifest !== undefined && manifest === undefined) {
    errors.push("manifest.json must contain a JSON object");
  }

  const rawWorks = Array.isArray(parsedBooks) ? parsedBooks : [];
  if (parsedBooks !== undefined && !Array.isArray(parsedBooks)) {
    errors.push("books.json must contain a JSON array");
  }

  let schemaFailures = 0;
  const works: Work[] = [];
  for (const [index, raw] of rawWorks.entries()) {
    const parsed = WorkSchema.safeParse(raw);
    if (parsed.success) {
      works.push(parsed.data);
    } else {
      schemaFailures += 1;
      if (schemaFailures <= 5) {
        const issue = parsed.error.issues[0];
        errors.push(
          `Work at index ${index} failed schema validation at ${issue?.path.join(".")}: ${issue?.message}`
        );
      }
    }
  }
  if (schemaFailures > 5) {
    errors.push(`...and ${schemaFailures - 5} more schema failures`);
  }

  if (manifest !== undefined) {
    const checksum = getObject(manifest.checksums);
    const expectedChecksum = getString(checksum, "booksJsonSha256");
    const actualChecksum = sha256Hex(input.booksJson);
    if (expectedChecksum === undefined) {
      errors.push("manifest checksum is missing");
    } else if (expectedChecksum !== actualChecksum) {
      errors.push(
        `Snapshot checksum mismatch: manifest ${expectedChecksum} != actual ${actualChecksum}`
      );
    }

    const manifestCounts = getObject(manifest.counts);
    const selectedInManifest = getNumber(manifestCounts, "selectedWorks");
    if (selectedInManifest === undefined) {
      errors.push("manifest counts.selectedWorks is missing");
    } else if (selectedInManifest !== rawWorks.length) {
      errors.push(
        `manifest counts.selectedWorks ${selectedInManifest} does not match snapshot length ${rawWorks.length}`
      );
    }
  }

  const primaryCategoryCounts: Record<string, number> = Object.fromEntries(
    CATEGORY_SLUGS.map((slug) => [slug, 0])
  );
  let uncategorized = 0;
  const requiredFields = {
    schemaFailures,
    missingTitle: 0,
    missingAuthors: 0,
    missingDescription: 0,
    missingCategoryOrSubject: 0,
  };
  const provenance = {
    missingProvenance: 0,
    missingSourceUrl: 0,
    missingLicense: 0,
    missingAttribution: 0,
    missingProvenanceFieldList: 0,
  };
  const ids = new Set<string>();
  let duplicateIds = 0;
  const titleAuthorKeys = new Map<string, number>();
  const isbn13Counts = new Map<string, number>();
  const isbn10Counts = new Map<string, number>();

  for (const work of works) {
    if (work.title.trim() === "") requiredFields.missingTitle += 1;
    if (!work.authors.some((author) => author.trim() !== "")) {
      requiredFields.missingAuthors += 1;
    }
    if (work.description.trim() === "") requiredFields.missingDescription += 1;
    if (
      !work.categories.some((category) => category.trim() !== "") &&
      !work.subjects.some((subject) => subject.trim() !== "")
    ) {
      requiredFields.missingCategoryOrSubject += 1;
    }

    if (ids.has(work.id)) duplicateIds += 1;
    ids.add(work.id);

    const titleKey = normalizeTitleKey(work.title);
    const authorKey = normalizeAuthorKey(work.authors[0] ?? "");
    if (titleKey !== "" && authorKey !== "") {
      const key = `${titleKey}\u0000${authorKey}`;
      titleAuthorKeys.set(key, (titleAuthorKeys.get(key) ?? 0) + 1);
    }
    for (const isbn of work.isbn13) {
      isbn13Counts.set(isbn, (isbn13Counts.get(isbn) ?? 0) + 1);
    }
    for (const isbn of work.isbn10) {
      isbn10Counts.set(isbn, (isbn10Counts.get(isbn) ?? 0) + 1);
    }

    const primary = work.categories[0];
    if (primary !== undefined && CATEGORY_SET.has(primary)) {
      primaryCategoryCounts[primary] = (primaryCategoryCounts[primary] ?? 0) + 1;
    } else {
      uncategorized += 1;
    }

    if (work.provenance.length === 0) provenance.missingProvenance += 1;
    if (work.sourceUrl === undefined) provenance.missingSourceUrl += 1;
    if (work.license === undefined) provenance.missingLicense += 1;
    if (work.attribution === undefined) provenance.missingAttribution += 1;
    if (
      work.provenance.some((entry) => entry.fields.length === 0)
    ) {
      provenance.missingProvenanceFieldList += 1;
    }
  }

  if (duplicateIds > 0) {
    errors.push(`Duplicate work IDs found: ${duplicateIds}`);
  }
  if (schemaFailures > 0) {
    errors.push(`Schema validation failed for ${schemaFailures} works`);
  }
  if (requiredFields.missingTitle > 0) {
    errors.push(`Works missing title: ${requiredFields.missingTitle}`);
  }
  if (requiredFields.missingAuthors > 0) {
    errors.push(`Works missing author: ${requiredFields.missingAuthors}`);
  }
  if (requiredFields.missingDescription > 0) {
    errors.push(
      `Works missing description: ${requiredFields.missingDescription}`
    );
  }
  if (requiredFields.missingCategoryOrSubject > 0) {
    errors.push(
      `Works missing category or subject: ${requiredFields.missingCategoryOrSubject}`
    );
  }
  if (provenance.missingProvenance > 0) {
    errors.push(`Works missing provenance: ${provenance.missingProvenance}`);
  }
  if (provenance.missingSourceUrl > 0) {
    warnings.push(
      `Works missing sourceUrl: ${provenance.missingSourceUrl}`
    );
  }
  if (provenance.missingLicense > 0) {
    errors.push(`Works missing license: ${provenance.missingLicense}`);
  }
  if (provenance.missingAttribution > 0) {
    errors.push(
      `Works missing attribution: ${provenance.missingAttribution}`
    );
  }
  if (provenance.missingProvenanceFieldList > 0) {
    errors.push(
      `Provenance entries missing field lists: ${provenance.missingProvenanceFieldList}`
    );
  }

  const duplicateTitleAuthorKeys = countDuplicateKeys(titleAuthorKeys);
  const duplicateIsbn13Keys = countDuplicateKeys(isbn13Counts);
  const duplicateIsbn10Keys = countDuplicateKeys(isbn10Counts);
  if (duplicateTitleAuthorKeys > 0) {
    warnings.push(
      `Duplicate normalized title+author groups (conflicting identifiers may keep them separate): ${duplicateTitleAuthorKeys}`
    );
  }
  if (duplicateIsbn13Keys > 0) {
    warnings.push(
      `ISBN-13 values shared across works: ${duplicateIsbn13Keys}`
    );
  }
  if (duplicateIsbn10Keys > 0) {
    warnings.push(
      `ISBN-10 values shared across works: ${duplicateIsbn10Keys}`
    );
  }

  const quotaObject = manifest !== undefined ? getObject(manifest.quota) : undefined;
  const targetWorks = getNumber(quotaObject, "targetWorks") ?? null;
  const minPerCategory = getNumber(quotaObject, "minPerCategory") ?? null;
  const maxPerCategory = getNumber(quotaObject, "maxPerCategory") ?? null;
  const maxCategoryShare = getNumber(quotaObject, "maxCategoryShare") ?? null;
  if (manifest === undefined) {
    errors.push("manifest.json is required for quota validation");
  } else if (
    targetWorks === null ||
    minPerCategory === null ||
    maxPerCategory === null ||
    maxCategoryShare === null
  ) {
    errors.push("manifest quota configuration is incomplete");
  }

  const toleranceRatio = options.targetToleranceRatio ?? 0.05;
  let withinTarget = true;
  if (targetWorks !== null) {
    const allowedDelta = Math.max(1, Math.round(targetWorks * toleranceRatio));
    if (Math.abs(rawWorks.length - targetWorks) > allowedDelta) {
      withinTarget = false;
      const message = `Snapshot has ${rawWorks.length} works, outside target ${targetWorks} ± ${allowedDelta}`;
      errors.push(message);
      violations.push(message);
    }
  }

  const coverageEntries = new Map<
    string,
    { selected: number; shortfall: number }
  >();
  if (manifest !== undefined) {
    const rawCoverage = manifest.categoryCoverage;
    if (!Array.isArray(rawCoverage)) {
      errors.push("manifest categoryCoverage is missing");
    } else {
      for (const entry of rawCoverage) {
        if (typeof entry !== "object" || entry === null) continue;
        const record = entry as Record<string, unknown>;
        const slug = getString(record, "slug");
        if (slug === undefined) continue;
        coverageEntries.set(slug, {
          selected: getNumber(record, "selected") ?? 0,
          shortfall: getNumber(record, "shortfall") ?? 0,
        });
      }
    }
  }

  const shortfalls: string[] = [];
  for (const slug of CATEGORY_SLUGS) {
    const count = primaryCategoryCounts[slug] ?? 0;
    const manifestEntry = coverageEntries.get(slug);
    if (manifestEntry !== undefined && manifestEntry.selected !== count) {
      const message = `categoryCoverage mismatch for ${slug}: manifest selected ${manifestEntry.selected}, snapshot has ${count}`;
      errors.push(message);
      violations.push(message);
    }

    if (minPerCategory !== null && count < minPerCategory) {
      const requiredShortfall = minPerCategory - count;
      const documentedShortfall =
        manifestEntry !== undefined && manifestEntry.shortfall >= requiredShortfall;
      if (!documentedShortfall) {
        const message = `${slug} shortfall of ${requiredShortfall} is not documented in the manifest`;
        errors.push(message);
        violations.push(message);
      } else {
        shortfalls.push(`${slug}: ${requiredShortfall}`);
      }
    }

    if (maxPerCategory !== null && count > maxPerCategory) {
      const message = `${slug} primary category count ${count} exceeds cap ${maxPerCategory}`;
      errors.push(message);
      violations.push(message);
    }
    if (
      maxCategoryShare !== null &&
      works.length > 0 &&
      count / works.length > maxCategoryShare + 1e-9
    ) {
      const message = `${slug} primary category share ${(count / works.length).toFixed(4)} exceeds cap ${maxCategoryShare}`;
      errors.push(message);
      violations.push(message);
    }
  }

  if (manifest !== undefined) {
    const coverage = getObject(manifest.coverage);
    if (coverage === undefined) {
      errors.push("manifest coverage report is missing");
    } else {
      const ratings = getObject(coverage.ratings);
      if (ratings === undefined) {
        errors.push("manifest ratings coverage report is missing");
      }
    }
    const licensing = getObject(manifest.licensing);
    if (
      licensing === undefined ||
      getString(licensing, "status") === undefined ||
      !Array.isArray(licensing.sources) ||
      licensing.sources.length === 0
    ) {
      errors.push("manifest licensing check is missing or invalid");
    }
  }

  const maxPrimaryCategoryCount = Math.max(
    0,
    ...Object.values(primaryCategoryCounts)
  );
  const maxPrimaryCategoryShare =
    works.length > 0 ? maxPrimaryCategoryCount / works.length : 0;

  return {
    ok: errors.length === 0,
    errors,
    warnings,
    counts: {
      works: rawWorks.length,
      uniqueIds: ids.size,
      duplicateIds,
      primaryCategoryCounts,
      uncategorized,
      maxPrimaryCategoryCount,
      maxPrimaryCategoryShare,
    },
    quota: {
      targetWorks,
      minPerCategory,
      maxPerCategory,
      maxCategoryShare,
      withinTarget,
      shortfalls,
      violations,
    },
    requiredFields,
    provenance,
    duplicates: {
      duplicateTitleAuthorKeys,
      duplicateIsbn13Keys,
      duplicateIsbn10Keys,
    },
  };
}

function getObject(value: unknown): Record<string, unknown> | undefined {
  if (typeof value === "object" && value !== null && !Array.isArray(value)) {
    return value as Record<string, unknown>;
  }
  return undefined;
}

function getString(
  record: Record<string, unknown> | undefined,
  key: string
): string | undefined {
  if (record === undefined) return undefined;
  const value = record[key];
  return typeof value === "string" && value.trim() !== "" ? value : undefined;
}

function getNumber(
  record: Record<string, unknown> | undefined,
  key: string
): number | undefined {
  if (record === undefined) return undefined;
  const value = record[key];
  return typeof value === "number" && Number.isFinite(value)
    ? value
    : undefined;
}

function countDuplicateKeys(counts: ReadonlyMap<string, number>): number {
  let duplicates = 0;
  for (const count of counts.values()) {
    if (count > 1) duplicates += 1;
  }
  return duplicates;
}
