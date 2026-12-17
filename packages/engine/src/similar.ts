import {
  BookSummarySchema,
  SearchFiltersSchema,
  SimilarBooksResponseSchema,
  type BookSummary,
  type SearchFilters,
  type SimilarBookItem,
  type SimilarBooksResponse,
} from "@semantic-books/schemas";
import { buildFilterWhereClause } from "./filters";
import { paginateResults } from "./pagination";
import { normalizeTitle } from "./query-normalize";
import type {
  BookVectorSearchHit,
  BookVectorSearchOptions,
} from "./repository";
import type { BookRow } from "./schema";

export const SIMILAR_RESULT_LIMIT = 50;
export const DEFAULT_SIMILAR_LIMIT = 20;

export interface SimilarBooksInput {
  workId: string;
  category?: string[];
  author?: string;
  yearFrom?: number;
  yearTo?: number;
  minRating?: number;
  maxRating?: number;
  page?: number;
  limit?: number;
}

export interface SimilarBooksRepository {
  getById(id: string): Promise<BookRow | null>;
  vectorSearch(
    vector: number[],
    options?: BookVectorSearchOptions
  ): Promise<BookVectorSearchHit[]>;
}

export interface SimilarBooksDependencies {
  repository: SimilarBooksRepository;
}

export async function getSimilarBooks(
  input: SimilarBooksInput,
  dependencies: SimilarBooksDependencies
): Promise<SimilarBooksResponse | null> {
  const source = await dependencies.repository.getById(input.workId);
  if (source === null) {
    return null;
  }

  const filters = extractSimilarFilters(input);
  const where = buildFilterWhereClause(filters);
  const hits = await dependencies.repository.vectorSearch(source.embedding, {
    limit: SIMILAR_RESULT_LIMIT + 1,
    ...(where !== undefined ? { where } : {}),
  });

  const results: SimilarBookItem[] = [];
  const seen = new Set<string>();
  const seenWorkIdentities = new Set<string>();
  const sourceIdentity = buildWorkIdentity(source);
  if (sourceIdentity !== null) {
    seenWorkIdentities.add(sourceIdentity);
  }
  for (const hit of hits) {
    const id = hit.row.id;
    if (id === input.workId || seen.has(id)) {
      continue;
    }
    const identity = buildWorkIdentity(hit.row);
    if (identity !== null && seenWorkIdentities.has(identity)) {
      continue;
    }
    seen.add(id);
    if (identity !== null) {
      seenWorkIdentities.add(identity);
    }
    results.push(toSimilarBookItem(hit.row, hit.similarity));
    if (results.length === SIMILAR_RESULT_LIMIT) {
      break;
    }
  }

  const { items, pagination } = paginateResults(results, {
    page: input.page ?? 1,
    limit: input.limit ?? DEFAULT_SIMILAR_LIMIT,
  });

  return SimilarBooksResponseSchema.parse({
    workId: input.workId,
    results: items,
    pagination,
    filters,
  });
}

function buildWorkIdentity(row: BookRow): string | null {
  const title = normalizeTitle(row.title);
  const firstAuthor = normalizeTitle(row.authors[0] ?? "");
  if (title === "" || firstAuthor === "") {
    return null;
  }
  return `${title}|${firstAuthor}`;
}

function extractSimilarFilters(input: SimilarBooksInput): SearchFilters {
  return SearchFiltersSchema.parse({
    ...(input.category !== undefined ? { category: input.category } : {}),
    ...(input.author !== undefined ? { author: input.author } : {}),
    ...(input.yearFrom !== undefined ? { yearFrom: input.yearFrom } : {}),
    ...(input.yearTo !== undefined ? { yearTo: input.yearTo } : {}),
    ...(input.minRating !== undefined ? { minRating: input.minRating } : {}),
    ...(input.maxRating !== undefined ? { maxRating: input.maxRating } : {}),
  });
}

function toSimilarBookItem(row: BookRow, similarity: number): SimilarBookItem {
  return {
    book: toBookSummary(row),
    similarity,
    matchTypes: ["semantic"],
  };
}

function toBookSummary(row: BookRow): BookSummary {
  return BookSummarySchema.parse({
    id: row.id,
    title: row.title,
    authors: [...row.authors],
    description: row.description,
    categories: [...row.categories],
    ...(row.coverUrl !== null ? { coverUrl: row.coverUrl } : {}),
    ...(row.rating !== null ? { rating: row.rating } : {}),
    ...(row.ratingsCount !== null ? { ratingsCount: row.ratingsCount } : {}),
    ...(row.publishedYear !== null ? { publishedYear: row.publishedYear } : {}),
  });
}
