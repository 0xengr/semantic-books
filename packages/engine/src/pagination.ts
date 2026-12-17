import type { Pagination } from "@semantic-books/schemas";

export const SEARCH_RESULT_WINDOW = 50;
export const MAX_PAGE_LIMIT = 50;

export interface PaginationOptions {
  page: number;
  limit: number;
}

export interface PaginatedResult<T> {
  items: T[];
  pagination: Pagination;
}

export function paginateResults<T>(
  items: readonly T[],
  options: PaginationOptions
): PaginatedResult<T> {
  const { page, limit } = options;
  if (!Number.isInteger(page) || page < 1) {
    throw new Error("page must be a positive integer");
  }
  if (!Number.isInteger(limit) || limit < 1 || limit > MAX_PAGE_LIMIT) {
    throw new Error(`limit must be an integer between 1 and ${MAX_PAGE_LIMIT}`);
  }

  const offset = (page - 1) * limit;
  const pageItems = items.slice(offset, offset + limit);
  return {
    items: pageItems,
    pagination: {
      page,
      limit,
      total: items.length,
      hasMore: offset + pageItems.length < items.length,
    },
  };
}
