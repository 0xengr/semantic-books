import { z } from "zod";
import { BookSummarySchema, WorkSchema } from "./work";

const CURRENT_YEAR = new Date().getFullYear();
const NonEmptyStringSchema = z.string().trim().min(1);

export const SearchModeSchema = z.enum(["auto", "lexical", "semantic"]);
export type SearchMode = z.infer<typeof SearchModeSchema>;

export const RetrievalModeSchema = z.enum([
  "hybrid",
  "lexical",
  "semantic",
  "browse",
]);
export type RetrievalMode = z.infer<typeof RetrievalModeSchema>;

export const ExactMatchStatusSchema = z.enum([
  "matched",
  "not_in_catalog",
  "excluded_by_filters",
  "not_applicable",
]);
export type ExactMatchStatus = z.infer<typeof ExactMatchStatusSchema>;

export const ExactMatchQueryKindSchema = z.enum(["title", "isbn"]).nullable();
export type ExactMatchQueryKind = z.infer<typeof ExactMatchQueryKindSchema>;

export const MatchTypeSchema = z.enum(["exact", "semantic", "lexical"]);
export type MatchType = z.infer<typeof MatchTypeSchema>;

export const SearchFiltersSchema = z.object({
  category: z.array(NonEmptyStringSchema).optional(),
  author: NonEmptyStringSchema.optional(),
  yearFrom: z.coerce.number().int().min(1000).max(CURRENT_YEAR).optional(),
  yearTo: z.coerce.number().int().min(1000).max(CURRENT_YEAR).optional(),
  minRating: z.coerce.number().min(0).max(5).optional(),
  maxRating: z.coerce.number().min(0).max(5).optional(),
});
export type SearchFilters = z.infer<typeof SearchFiltersSchema>;

export const SearchRequestSchema = SearchFiltersSchema.extend({
  q: z.string().trim().min(1).max(300).optional(),
  mode: SearchModeSchema.default("auto"),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(50).default(20),
}).superRefine((data, ctx) => {
  const hasFilter =
    (data.category !== undefined && data.category.length > 0) ||
    data.author !== undefined ||
    data.yearFrom !== undefined ||
    data.yearTo !== undefined ||
    data.minRating !== undefined ||
    data.maxRating !== undefined;

  if (data.q === undefined && !hasFilter) {
    ctx.addIssue({
      code: "custom",
      path: ["q"],
      message: "q is required unless at least one filter is provided",
    });
  }

  if (
    data.yearFrom !== undefined &&
    data.yearTo !== undefined &&
    data.yearFrom > data.yearTo
  ) {
    ctx.addIssue({
      code: "custom",
      path: ["yearTo"],
      message: "yearFrom must be less than or equal to yearTo",
    });
  }

  if (
    data.minRating !== undefined &&
    data.maxRating !== undefined &&
    data.minRating > data.maxRating
  ) {
    ctx.addIssue({
      code: "custom",
      path: ["maxRating"],
      message: "minRating must be less than or equal to maxRating",
    });
  }
});
export type SearchRequest = z.infer<typeof SearchRequestSchema>;

export const ExactMatchSchema = z.object({
  status: ExactMatchStatusSchema,
  queryKind: ExactMatchQueryKindSchema,
  workIds: z.array(NonEmptyStringSchema),
});
export type ExactMatch = z.infer<typeof ExactMatchSchema>;

export const PaginationSchema = z.object({
  page: z.number().int().min(1),
  limit: z.number().int().min(1).max(50),
  total: z.number().int().min(0),
  hasMore: z.boolean(),
});
export type Pagination = z.infer<typeof PaginationSchema>;

export const SearchResultItemSchema = z.object({
  book: BookSummarySchema,
  similarity: z.number().min(-1).max(1).nullable(),
  matchTypes: z.array(MatchTypeSchema).min(1),
});
export type SearchResultItem = z.infer<typeof SearchResultItemSchema>;

export const SearchResponseSchema = z.object({
  query: z.string().max(300),
  mode: SearchModeSchema,
  retrievalMode: RetrievalModeSchema,
  exactMatch: ExactMatchSchema,
  results: z.array(SearchResultItemSchema),
  pagination: PaginationSchema,
  filters: SearchFiltersSchema,
});
export type SearchResponse = z.infer<typeof SearchResponseSchema>;

export const SimilarBookItemSchema = SearchResultItemSchema.extend({
  similarity: z.number().min(-1).max(1),
});
export type SimilarBookItem = z.infer<typeof SimilarBookItemSchema>;

export const SimilarBooksResponseSchema = z.object({
  workId: NonEmptyStringSchema,
  results: z.array(SimilarBookItemSchema),
  pagination: PaginationSchema,
  filters: SearchFiltersSchema,
});
export type SimilarBooksResponse = z.infer<typeof SimilarBooksResponseSchema>;

export const PopularBasisSchema = z.enum([
  "bayesian_rating",
  "most_rated_fallback",
]);
export type PopularBasis = z.infer<typeof PopularBasisSchema>;

export const PopularBooksResponseSchema = z.object({
  basis: PopularBasisSchema,
  items: z.array(BookSummarySchema),
});
export type PopularBooksResponse = z.infer<typeof PopularBooksResponseSchema>;

export const CategorySchema = z.object({
  slug: NonEmptyStringSchema,
  label: NonEmptyStringSchema,
  count: z.number().int().min(0),
});
export type Category = z.infer<typeof CategorySchema>;

export const CategoriesResponseSchema = z.object({
  categories: z.array(CategorySchema),
});
export type CategoriesResponse = z.infer<typeof CategoriesResponseSchema>;

export const BookDetailResponseSchema = WorkSchema;
export type BookDetailResponse = z.infer<typeof BookDetailResponseSchema>;
