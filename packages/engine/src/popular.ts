import {
  BookSummarySchema,
  PopularBooksResponseSchema,
  type BookSummary,
  type PopularBooksResponse,
} from "@semantic-books/schemas";
import { MAX_PAGE_LIMIT } from "./pagination";
import type { BookQueryOptions } from "./repository";
import type { BookRow } from "./schema";

export const DEFAULT_MIN_RATINGS = 10;
export const DEFAULT_PRIOR_WEIGHT = 50;
export const DEFAULT_MIN_QUALIFYING = 12;
export const DEFAULT_POPULAR_LIMIT = 12;

export interface PopularBooksInput {
  limit?: number;
  category?: string;
  minRatings?: number;
  priorWeight?: number;
  priorMean?: number;
  minQualifying?: number;
}

export interface PopularBooksRepository {
  query(options?: BookQueryOptions): Promise<BookRow[]>;
}

export interface PopularBooksDependencies {
  repository: PopularBooksRepository;
}

export interface BayesianScoreInput {
  rating: number;
  ratingsCount: number;
  catalogMean: number;
  priorWeight?: number;
}

export function computeBayesianScore(input: BayesianScoreInput): number {
  const priorWeight = input.priorWeight ?? DEFAULT_PRIOR_WEIGHT;
  if (!Number.isFinite(priorWeight) || priorWeight <= 0) {
    throw new Error("priorWeight must be a positive finite number");
  }
  if (!Number.isFinite(input.rating) || !Number.isFinite(input.ratingsCount)) {
    throw new Error("rating and ratingsCount must be finite numbers");
  }
  if (input.ratingsCount < 0) {
    throw new Error("ratingsCount must not be negative");
  }
  if (!Number.isFinite(input.catalogMean)) {
    throw new Error("catalogMean must be a finite number");
  }

  const v = input.ratingsCount;
  const m = priorWeight;
  return (v / (v + m)) * input.rating + (m / (v + m)) * input.catalogMean;
}

export async function getPopularBooks(
  input: PopularBooksInput,
  dependencies: PopularBooksDependencies
): Promise<PopularBooksResponse> {
  const limit = input.limit ?? DEFAULT_POPULAR_LIMIT;
  if (!Number.isInteger(limit) || limit < 1 || limit > MAX_PAGE_LIMIT) {
    throw new Error(`limit must be an integer between 1 and ${MAX_PAGE_LIMIT}`);
  }

  const minRatings = input.minRatings ?? DEFAULT_MIN_RATINGS;
  if (!Number.isInteger(minRatings) || minRatings < 0) {
    throw new Error("minRatings must be a non-negative integer");
  }

  const priorWeight = input.priorWeight ?? DEFAULT_PRIOR_WEIGHT;
  if (!Number.isFinite(priorWeight) || priorWeight <= 0) {
    throw new Error("priorWeight must be a positive finite number");
  }

  const minQualifying = input.minQualifying ?? DEFAULT_MIN_QUALIFYING;
  if (!Number.isInteger(minQualifying) || minQualifying < 1) {
    throw new Error("minQualifying must be a positive integer");
  }

  const categoryInput = input.category?.trim().toLowerCase();
  const category =
    categoryInput !== undefined && categoryInput !== ""
      ? categoryInput
      : undefined;

  const rows = await dependencies.repository.query();
  const catalogMean =
    input.priorMean !== undefined
      ? validatePriorMean(input.priorMean)
      : computeCatalogMeanRating(rows);

  const matchingRows =
    category === undefined
      ? rows
      : rows.filter((row) =>
          row.categories.some(
            (value) => value.trim().toLowerCase() === category
          )
        );

  const ratedRows = matchingRows.filter(
    (row) => row.rating !== null && row.ratingsCount !== null
  );
  const qualifying = ratedRows.filter(
    (row) => row.ratingsCount !== null && row.ratingsCount >= minRatings
  );

  let basis: PopularBooksResponse["basis"];
  let selected: BookRow[];

  if (qualifying.length < minQualifying) {
    basis = "most_rated_fallback";
    selected = [...ratedRows].sort(compareMostRatedRows);
  } else {
    basis = "bayesian_rating";
    const scored = qualifying.map((row) => ({
      row,
      score: computeBayesianScore({
        rating: row.rating!,
        ratingsCount: row.ratingsCount!,
        catalogMean,
        priorWeight,
      }),
    }));
    scored.sort(
      (left, right) =>
        right.score - left.score || compareMostRatedRows(left.row, right.row)
    );
    selected = scored.map((entry) => entry.row);
  }

  const items = selected.slice(0, limit).map(toBookSummary);
  return PopularBooksResponseSchema.parse({ basis, items });
}

function computeCatalogMeanRating(rows: readonly BookRow[]): number {
  let total = 0;
  let count = 0;
  for (const row of rows) {
    if (row.rating !== null && Number.isFinite(row.rating)) {
      total += row.rating;
      count += 1;
    }
  }
  return count === 0 ? 0 : total / count;
}

function validatePriorMean(value: number): number {
  if (!Number.isFinite(value)) {
    throw new Error("priorMean must be a finite number");
  }
  return value;
}

function compareMostRatedRows(left: BookRow, right: BookRow): number {
  const countOrder = compareNullableDescending(
    left.ratingsCount,
    right.ratingsCount
  );
  if (countOrder !== 0) {
    return countOrder;
  }
  const ratingOrder = compareNullableDescending(left.rating, right.rating);
  if (ratingOrder !== 0) {
    return ratingOrder;
  }
  return left.id.localeCompare(right.id);
}

function compareNullableDescending(
  left: number | null,
  right: number | null
): number {
  if (left === right) {
    return 0;
  }
  if (left === null) {
    return 1;
  }
  if (right === null) {
    return -1;
  }
  return right - left;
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
