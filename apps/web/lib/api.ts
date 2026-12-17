import {
  BookDetailResponseSchema,
  CategoriesResponseSchema,
  ErrorEnvelopeSchema,
  PopularBooksResponseSchema,
  SearchResponseSchema,
  SimilarBooksResponseSchema,
  type BookDetailResponse,
  type CategoriesResponse,
  type PopularBooksResponse,
  type SearchFilters,
  type SearchResponse,
  type SimilarBooksResponse,
} from "@semantic-books/schemas"

type Schema<T> = {
  parse: (input: unknown) => T
}

type FetchLike = (
  input: string | URL | Request,
  init?: RequestInit
) => Promise<Response>

export type ApiRequestOptions = {
  baseUrl?: string
  fetchImpl?: FetchLike
}

export class ApiError extends Error {
  readonly status: number
  readonly code?: string
  readonly details?: unknown

  constructor(
    message: string,
    options: { status: number; code?: string; details?: unknown }
  ) {
    super(message)
    this.name = "ApiError"
    this.status = options.status
    this.code = options.code
    this.details = options.details
  }
}

export function getApiBaseUrl(
  env: Record<string, string | undefined> = process.env
) {
  const configured = env.API_BASE_URL?.trim()
  const baseUrl =
    configured !== undefined && configured !== ""
      ? configured
      : "http://localhost:3001"
  return baseUrl.replace(/\/+$/, "")
}

async function requestJson<T>(
  path: string,
  schema: Schema<T>,
  options: ApiRequestOptions = {}
): Promise<T> {
  const baseUrl = (options.baseUrl ?? getApiBaseUrl()).replace(/\/+$/, "")
  const fetchImpl = options.fetchImpl ?? fetch
  const response = await fetchImpl(`${baseUrl}${path}`, {
    cache: "no-store",
  })

  let payload: unknown = null
  try {
    payload = await response.json()
  } catch {
    payload = null
  }

  if (!response.ok) {
    const parsedError = ErrorEnvelopeSchema.safeParse(payload)
    if (parsedError.success) {
      throw new ApiError(parsedError.data.error.message, {
        status: response.status,
        code: parsedError.data.error.code,
        details: parsedError.data.error.details,
      })
    }

    throw new ApiError(`API request failed with status ${response.status}`, {
      status: response.status,
    })
  }

  return schema.parse(payload)
}

export function getCategories(
  options: ApiRequestOptions = {}
): Promise<CategoriesResponse> {
  return requestJson("/api/categories", CategoriesResponseSchema, options)
}

export function getPopularBooks(
  options: ApiRequestOptions & { limit?: number; category?: string } = {}
): Promise<PopularBooksResponse> {
  const searchParams = new URLSearchParams()
  if (options.limit !== undefined) {
    searchParams.set("limit", String(options.limit))
  }
  if (options.category !== undefined && options.category.trim() !== "") {
    searchParams.set("category", options.category.trim())
  }
  const query = searchParams.toString()
  return requestJson(
    `/api/books/popular${query === "" ? "" : `?${query}`}`,
    PopularBooksResponseSchema,
    options
  )
}

export type SearchQueryParams = Record<
  string,
  string | string[] | undefined
>

const SEARCH_SINGLE_KEYS = [
  "q",
  "mode",
  "author",
  "yearFrom",
  "yearTo",
  "minRating",
  "maxRating",
  "page",
  "limit",
] as const

function readSingleParam(
  value: string | string[] | undefined
): string | undefined {
  const raw = Array.isArray(value) ? value[0] : value
  if (typeof raw !== "string") {
    return undefined
  }
  const trimmed = raw.trim()
  return trimmed === "" ? undefined : trimmed
}

function readCategorySlugs(
  value: string | string[] | undefined
): string[] {
  if (value === undefined) {
    return []
  }

  const rawValues = Array.isArray(value) ? value : [value]
  return rawValues
    .flatMap((item) => item.split(","))
    .map((item) => item.trim())
    .filter((item) => item !== "")
}

export function buildSearchApiQuery(params: SearchQueryParams): string {
  const query = new URLSearchParams()

  for (const key of SEARCH_SINGLE_KEYS) {
    const value = readSingleParam(params[key])
    if (value !== undefined) {
      query.set(key, value)
    }
  }

  for (const category of readCategorySlugs(params.category)) {
    query.append("category", category)
  }

  return query.toString()
}

export function hasSearchCriteria(params: SearchQueryParams): boolean {
  if (readSingleParam(params.q) !== undefined) {
    return true
  }
  if (readCategorySlugs(params.category).length > 0) {
    return true
  }
  return (
    readSingleParam(params.author) !== undefined ||
    readSingleParam(params.yearFrom) !== undefined ||
    readSingleParam(params.yearTo) !== undefined ||
    readSingleParam(params.minRating) !== undefined ||
    readSingleParam(params.maxRating) !== undefined
  )
}

export function buildClearFiltersHref(params: SearchQueryParams): string {
  const query = new URLSearchParams()
  const q = readSingleParam(params.q)
  const mode = readSingleParam(params.mode)
  if (q !== undefined) {
    query.set("q", q)
  }
  if (mode !== undefined) {
    query.set("mode", mode)
  }
  const queryString = query.toString()
  return queryString === "" ? "/search" : `/search?${queryString}`
}

export type SearchParamsLike = URLSearchParams | { toString(): string }

export type SearchParamUpdates = Record<
  string,
  string | string[] | null | undefined
>

export function buildSearchHrefWithUpdates(
  params: SearchParamsLike,
  updates: SearchParamUpdates,
  options: { resetPage?: boolean } = {}
): string {
  const search = new URLSearchParams(params.toString())

  for (const [key, value] of Object.entries(updates)) {
    search.delete(key)
    if (value === null || value === undefined) {
      continue
    }
    if (Array.isArray(value)) {
      for (const item of value) {
        const trimmed = item.trim()
        if (trimmed !== "") {
          search.append(key, trimmed)
        }
      }
    } else {
      const trimmed = value.trim()
      if (trimmed !== "") {
        search.set(key, trimmed)
      }
    }
  }

  if (options.resetPage === true && !("page" in updates)) {
    search.delete("page")
  }

  const queryString = search.toString()
  return queryString === "" ? "/search" : `/search?${queryString}`
}

export function countActiveFilters(filters: SearchFilters): number {
  const categories = filters.category?.length ?? 0
  return (
    categories +
    (filters.author !== undefined ? 1 : 0) +
    (filters.yearFrom !== undefined ? 1 : 0) +
    (filters.yearTo !== undefined ? 1 : 0) +
    (filters.minRating !== undefined ? 1 : 0) +
    (filters.maxRating !== undefined ? 1 : 0)
  )
}

export function formatApiError(error: ApiError): string {
  const details = error.details
  if (
    details !== null &&
    typeof details === "object" &&
    "issues" in details &&
    Array.isArray(details.issues)
  ) {
    const messages = details.issues
      .map((issue) => {
        if (issue === null || typeof issue !== "object") {
          return null
        }
        const issuePath = (issue as { path?: unknown }).path
        const path = Array.isArray(issuePath)
          ? issuePath
              .map((part: unknown): string => String(part))
              .filter((part: string): boolean => part !== "")
              .join(".")
          : ""
        const message =
          typeof issue.message === "string" ? issue.message : ""
        if (message === "") {
          return null
        }
        return path === "" ? message : `${path}: ${message}`
      })
      .filter((message): message is string => message !== null)

    if (messages.length > 0) {
      return `${error.message}: ${messages.join("; ")}`
    }
  }

  return error.message
}

export function searchBooks(
  query: string | URLSearchParams,
  options: ApiRequestOptions = {}
): Promise<SearchResponse> {
  const queryString =
    typeof query === "string"
      ? query.replace(/^\?/, "")
      : query.toString()
  return requestJson(
    `/api/books/search${queryString === "" ? "" : `?${queryString}`}`,
    SearchResponseSchema,
    options
  )
}

export function getBookDetail(
  id: string,
  options: ApiRequestOptions = {}
): Promise<BookDetailResponse> {
  return requestJson(
    `/api/books/${encodeURIComponent(id)}`,
    BookDetailResponseSchema,
    options
  )
}

export function getSimilarBooks(
  id: string,
  query: string | URLSearchParams = "",
  options: ApiRequestOptions = {}
): Promise<SimilarBooksResponse> {
  const queryString =
    typeof query === "string"
      ? query.replace(/^\?/, "")
      : query.toString()
  return requestJson(
    `/api/books/${encodeURIComponent(id)}/similar${queryString === "" ? "" : `?${queryString}`}`,
    SimilarBooksResponseSchema,
    options
  )
}
