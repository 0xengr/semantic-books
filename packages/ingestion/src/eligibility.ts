export const ELIGIBILITY_FAILURE_REASONS = [
  "missing_title",
  "missing_author",
  "missing_description",
  "missing_category_or_subject",
] as const;

export type EligibilityFailure = (typeof ELIGIBILITY_FAILURE_REASONS)[number];

export interface EligibilityCandidate {
  title?: string | null;
  authors?: readonly string[] | null;
  description?: string | null;
  categories?: readonly string[] | null;
  subjects?: readonly string[] | null;
}

export interface EligibilityResult {
  eligible: boolean;
  failures: EligibilityFailure[];
}

export function checkEligibility(
  candidate: EligibilityCandidate
): EligibilityResult {
  const failures: EligibilityFailure[] = [];

  if (!hasNonEmptyString(candidate.title)) {
    failures.push("missing_title");
  }
  if (
    !Array.isArray(candidate.authors) ||
    !candidate.authors.some(hasNonEmptyString)
  ) {
    failures.push("missing_author");
  }
  if (!hasNonEmptyString(candidate.description)) {
    failures.push("missing_description");
  }
  if (
    !Array.isArray(candidate.categories) &&
    !Array.isArray(candidate.subjects)
  ) {
    failures.push("missing_category_or_subject");
  } else {
    const hasCategory = Array.isArray(candidate.categories)
      ? candidate.categories.some(hasNonEmptyString)
      : false;
    const hasSubject = Array.isArray(candidate.subjects)
      ? candidate.subjects.some(hasNonEmptyString)
      : false;
    if (!hasCategory && !hasSubject) {
      failures.push("missing_category_or_subject");
    }
  }

  return { eligible: failures.length === 0, failures };
}

export function isEligible(candidate: EligibilityCandidate): boolean {
  return checkEligibility(candidate).eligible;
}

function hasNonEmptyString(value: string | null | undefined): boolean {
  return typeof value === "string" && value.trim().length > 0;
}
