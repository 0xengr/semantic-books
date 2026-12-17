import type { Metadata } from "next"

import { MobileFilterDrawer } from "@/components/mobile-filter-drawer"
import { Pagination } from "@/components/pagination"
import { SearchModeSelect } from "@/components/search-mode-select"
import { ActiveFilterSummary, SearchFilters } from "@/components/search-filters"
import { SearchForm } from "@/components/search-form"
import { SearchResults } from "@/components/search-results"
import { EmptyState, ErrorState } from "@/components/states"
import {
  ApiError,
  buildClearFiltersHref,
  buildSearchApiQuery,
  countActiveFilters,
  formatApiError,
  getCategories,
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
  const rawMode = firstValue(rawParams.mode).trim()
  const mode =
    rawMode === "lexical" || rawMode === "semantic" ? rawMode : "auto"
  const hasCriteria = hasSearchCriteria(rawParams)
  const clearFiltersHref = buildClearFiltersHref(rawParams)

  const categoriesPromise = getCategories()
    .then((response) => response.categories)
    .catch(() => [])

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

  const categories = await categoriesPromise
  const filters = response?.filters ?? {}
  const activeFilterCount = countActiveFilters(filters)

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
        <SearchModeSelect value={mode} className="mt-4" />
      </header>

      <div className="mt-8 grid gap-8 lg:grid-cols-4">
        <aside className="hidden lg:col-span-1 lg:block">
          <div className="sticky top-6">
            <h2 className="font-serif text-xl text-foreground">Filters</h2>
            <SearchFilters
              filters={filters}
              categories={categories}
              idPrefix="sidebar"
              className="mt-3"
            />
          </div>
        </aside>

        <div className="min-w-0 lg:col-span-3">
          <div className="mb-4 flex flex-wrap items-center gap-3 lg:hidden">
            <MobileFilterDrawer
              filters={filters}
              categories={categories}
              activeFilterCount={activeFilterCount}
            />
          </div>

          {response !== null && activeFilterCount > 0 && (
            <ActiveFilterSummary
              filters={response.filters}
              categories={categories}
              clearFiltersHref={clearFiltersHref}
              className="mb-4"
            />
          )}

          {!hasCriteria ? (
            <EmptyState
              title="Start with a description, title, ISBN, or category"
              description="Enter a natural-language description to search by meaning, use an exact title or ISBN lookup, or choose a category filter."
            />
          ) : invalidMessage !== null ? (
            <ErrorState
              title="Invalid search parameters"
              description={invalidMessage}
              retryHref="/search"
              retryLabel="Reset search"
            />
          ) : response !== null ? (
            <>
              <SearchResults
                response={response}
                clearFiltersHref={clearFiltersHref}
              />
              <Pagination pagination={response.pagination} />
            </>
          ) : null}
        </div>
      </div>
    </div>
  )
}
