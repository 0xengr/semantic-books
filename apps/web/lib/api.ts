import {
  CategoriesResponseSchema,
  ErrorEnvelopeSchema,
  PopularBooksResponseSchema,
  type CategoriesResponse,
  type PopularBooksResponse,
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
