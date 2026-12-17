import type { Metadata } from "next"

import { SearchForm } from "@/components/search-form"
import { SearchResults } from "@/components/search-results"
import { EmptyState, ErrorState } from "@/components/states"
import {
  ApiError,
  buildClearFiltersHref,
  buildSearchApiQuery,
  formatApiError,
  hasSearchCriteria,
  searchBooks,
  type SearchQueryParams,
} from "@/lib/api"

export const dynamic = "force-dynamic"

export const metadata: Metadata = {
  title: "Search",
}

type SearchPageProps = {
  searchParams: Promise<SearchQueryParams>
}

function firstValue(value: string | string[] | undefined) {
  return (
    (typeof value === "string" ? value : Array.isArray(value) ? value[0] : "") ??
    ""
  )
}

export default async function SearchPage({ searchParams }: SearchPageProps) {
  const rawParams = await searchParams
  const queryValue = firstValue(rawParams.q).trim()
  const hasCriteria = hasSearchCriteria(rawParams)
  const clearFiltersHref = buildClearFiltersHref(rawParams)

  let response = null
  let invalidMessage: string | null = null

  if (hasCriteria) {
    try {
      response = await searchBooks(buildSearchApiQuery(rawParams))
    } catch (error) {
      if (error instanceof ApiError && error.status === 400) {
        invalidMessage = formatApiError(error)
      } else {
        throw error
      }
    }
  }

  return (
    <div className="mx-auto max-w-6xl px-4 py-8 sm:px-6 sm:py-10 lg:px-8">
      <header className="max-w-3xl">
        <p className="text-xs font-semibold tracking-widest text-muted-foreground uppercase">
          Catalog search
        </p>
        <h1 className="mt-2 font-serif text-3xl text-foreground sm:text-4xl">
          Search the catalog
        </h1>
        <SearchForm
          id="page-search-query"
          defaultValue={queryValue}
          className="mt-5"
        />
      </header>

      <div className="mt-8">
        {!hasCriteria ? (
          <EmptyState
            title="Start with a description, title, ISBN, or category"
            description="Enter a natural-language description to search by meaning, or use an exact title or ISBN lookup."
          />
        ) : invalidMessage !== null ? (
          <ErrorState
            title="Invalid search parameters"
            description={invalidMessage}
            retryHref="/search"
            retryLabel="Reset search"
          />
        ) : response !== null ? (
          <SearchResults
            response={response}
            clearFiltersHref={clearFiltersHref}
          />
        ) : null}
      </div>
    </div>
  )
}
