import type { SearchFilters } from "@semantic-books/schemas";

export function hasActiveFilters(filters: SearchFilters): boolean {
  const hasCategories = (filters.category ?? []).some(
    (category) => category.trim() !== ""
  );
  return (
    hasCategories ||
    (filters.author?.trim() ?? "") !== "" ||
    filters.yearFrom !== undefined ||
    filters.yearTo !== undefined ||
    filters.minRating !== undefined ||
    filters.maxRating !== undefined
  );
}

export function buildFilterWhereClause(
  filters: SearchFilters
): string | undefined {
  const clauses: string[] = [];

  const categories = (filters.category ?? [])
    .map((category) => category.trim().toLowerCase())
    .filter((category) => category !== "");
  if (categories.length > 0) {
    const uniqueCategories = [...new Set(categories)];
    const categoryClauses = uniqueCategories.map(
      (category) =>
        `array_has(categories, ${quoteSqlString(category)})`
    );
    clauses.push(`(${categoryClauses.join(" OR ")})`);
  }

  const author = filters.author?.trim().toLowerCase().replace(/\s+/g, " ");
  if (author !== undefined && author !== "") {
    clauses.push(
      `contains(lower(array_to_string(authors, ' ')), ${quoteSqlString(author)})`
    );
  }

  if (filters.yearFrom !== undefined) {
    assertFiniteNumber("yearFrom", filters.yearFrom);
    clauses.push(`publishedYear >= ${filters.yearFrom}`);
  }
  if (filters.yearTo !== undefined) {
    assertFiniteNumber("yearTo", filters.yearTo);
    clauses.push(`publishedYear <= ${filters.yearTo}`);
  }

  if (filters.minRating !== undefined) {
    assertFiniteNumber("minRating", filters.minRating);
    clauses.push(`rating >= ${filters.minRating}`);
  }
  if (filters.maxRating !== undefined) {
    assertFiniteNumber("maxRating", filters.maxRating);
    clauses.push(`rating <= ${filters.maxRating}`);
  }

  return clauses.length > 0 ? clauses.join(" AND ") : undefined;
}

function quoteSqlString(value: string): string {
  return `'${value.replace(/'/g, "''")}'`;
}

function assertFiniteNumber(name: string, value: number): void {
  if (typeof value !== "number" || !Number.isFinite(value)) {
    throw new Error(`${name} must be a finite number`);
  }
}
