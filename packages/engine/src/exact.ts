import type {
  ExactMatch,
  ExactMatchQueryKind,
  SearchFilters,
} from "@semantic-books/schemas";
import {
  normalizeExactQuery,
  type NormalizedExactQuery,
} from "./query-normalize";
import type { BookRow } from "./schema";

export interface ExactMatchRepository {
  findByNormalizedTitle(normalizedTitle: string): Promise<BookRow[]>;
  findByIsbn(isbn: string): Promise<BookRow[]>;
}

export interface FindExactMatchOptions {
  repository: ExactMatchRepository;
  query?: string;
  filters?: SearchFilters;
}

export interface ExactMatchResult {
  exactMatch: ExactMatch;
  rows: BookRow[];
  excludedRows: BookRow[];
}

export async function findExactMatch(
  options: FindExactMatchOptions
): Promise<ExactMatchResult> {
  const { repository, query, filters } = options;
  const normalizedQuery =
    query === undefined ? null : normalizeExactQuery(query);

  if (normalizedQuery === null) {
    return {
      exactMatch: {
        status: "not_applicable",
        queryKind: null,
        workIds: [],
      },
      rows: [],
      excludedRows: [],
    };
  }

  const queryKind: ExactMatchQueryKind = normalizedQuery.kind;
  const catalogMatches = await findCatalogMatches(repository, normalizedQuery);
  const sortedMatches = [...catalogMatches].sort((left, right) =>
    left.id.localeCompare(right.id)
  );

  if (sortedMatches.length === 0) {
    return {
      exactMatch: {
        status: "not_in_catalog",
        queryKind,
        workIds: [],
      },
      rows: [],
      excludedRows: [],
    };
  }

  const rows: BookRow[] = [];
  const excludedRows: BookRow[] = [];
  for (const row of sortedMatches) {
    if (matchesFilters(row, filters)) {
      rows.push(row);
    } else {
      excludedRows.push(row);
    }
  }

  if (rows.length === 0) {
    return {
      exactMatch: {
        status: "excluded_by_filters",
        queryKind,
        workIds: [],
      },
      rows: [],
      excludedRows,
    };
  }

  return {
    exactMatch: {
      status: "matched",
      queryKind,
      workIds: rows.map((row) => row.id),
    },
    rows,
    excludedRows,
  };
}

async function findCatalogMatches(
  repository: ExactMatchRepository,
  query: NormalizedExactQuery
): Promise<BookRow[]> {
  if (query.kind === "title") {
    if (query.normalizedTitle === "") {
      return [];
    }
    return repository.findByNormalizedTitle(query.normalizedTitle);
  }

  const byId = new Map<string, BookRow>();
  for (const candidate of query.candidates) {
    const rows = await repository.findByIsbn(candidate);
    for (const row of rows) {
      if (!byId.has(row.id)) {
        byId.set(row.id, row);
      }
    }
  }
  return [...byId.values()];
}

function matchesFilters(
  row: BookRow,
  filters: SearchFilters | undefined
): boolean {
  if (filters === undefined) {
    return true;
  }

  const categories = (filters.category ?? [])
    .map((value) => value.trim().toLowerCase())
    .filter((value) => value !== "");
  if (categories.length > 0) {
    const rowCategories = row.categories.map((value) =>
      value.trim().toLowerCase()
    );
    if (!categories.some((category) => rowCategories.includes(category))) {
      return false;
    }
  }

  const author = filters.author?.trim();
  if (author !== undefined && author !== "") {
    const normalizedAuthor = normalizeComparableText(author);
    const matchesAuthor = row.authors.some((value) =>
      normalizeComparableText(value).includes(normalizedAuthor)
    );
    if (!matchesAuthor) {
      return false;
    }
  }

  if (filters.yearFrom !== undefined || filters.yearTo !== undefined) {
    if (row.publishedYear === null) {
      return false;
    }
    if (
      filters.yearFrom !== undefined &&
      row.publishedYear < filters.yearFrom
    ) {
      return false;
    }
    if (filters.yearTo !== undefined && row.publishedYear > filters.yearTo) {
      return false;
    }
  }

  if (filters.minRating !== undefined || filters.maxRating !== undefined) {
    if (row.rating === null) {
      return false;
    }
    if (filters.minRating !== undefined && row.rating < filters.minRating) {
      return false;
    }
    if (filters.maxRating !== undefined && row.rating > filters.maxRating) {
      return false;
    }
  }

  return true;
}

function normalizeComparableText(value: string): string {
  return value
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}
