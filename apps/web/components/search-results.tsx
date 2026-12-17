import Link from "next/link"

import type { SearchFilters, SearchResponse } from "@semantic-books/schemas"

import { BookCard } from "./book-card"
import { ExactMatchNotice } from "./exact-match-notice"
import { EmptyState } from "./states"

const modeLabels: Record<SearchResponse["mode"], string> = {
  auto: "Auto",
  lexical: "Keyword",
  semantic: "Meaning",
}

const retrievalLabels: Record<SearchResponse["retrievalMode"], string> = {
  hybrid: "Hybrid",
  lexical: "Keyword",
  semantic: "Meaning",
  browse: "Browse",
}

function hasActiveFilters(filters: SearchFilters) {
  return (
    (filters.category !== undefined && filters.category.length > 0) ||
    filters.author !== undefined ||
    filters.yearFrom !== undefined ||
    filters.yearTo !== undefined ||
    filters.minRating !== undefined ||
    filters.maxRating !== undefined
  )
}

type SearchResultsProps = {
  response: SearchResponse
  clearFiltersHref: string
  className?: string
}

export function SearchResults({
  response,
  clearFiltersHref,
  className,
}: SearchResultsProps) {
  const { query, results, exactMatch, pagination, filters, mode, retrievalMode } =
    response
  const missingExact = exactMatch.status === "not_in_catalog"
  const filtered = hasActiveFilters(filters)
  const totalPages = Math.max(1, Math.ceil(pagination.total / pagination.limit))
  const start =
    pagination.total === 0
      ? 0
      : (pagination.page - 1) * pagination.limit + 1
  const end =
    pagination.total === 0 ? 0 : start + Math.max(results.length - 1, 0)

  const countLabel =
    pagination.total === 0
      ? "No ranked results in this retrieval window"
      : `Showing ${start}–${end} of ${pagination.total} ranked result${pagination.total === 1 ? "" : "s"} · Page ${pagination.page} of ${totalPages}`

  return (
    <section className={className} aria-label="Search results">
      <div className="border-b border-border pb-4">
        <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
          <p className="font-serif text-2xl text-foreground">
            {query !== "" ? `“${query}”` : "Filtered books"}
          </p>
          <p className="text-xs font-medium tracking-wide text-muted-foreground uppercase">
            {modeLabels[mode]} · {retrievalLabels[retrievalMode]}
          </p>
        </div>
        <p
          role="status"
          aria-live="polite"
          className="mt-2 text-sm text-muted-foreground"
        >
          {countLabel}
        </p>
      </div>

      <div className="mt-4 space-y-4">
        <ExactMatchNotice
          exactMatch={exactMatch}
          clearFiltersHref={clearFiltersHref}
        />

        <div>
          <h2 className="font-serif text-2xl text-foreground">
            {missingExact ? "Alternatives" : "Results"}
          </h2>

          {results.length === 0 ? (
            <EmptyState
              className="mt-4"
              title={
                filtered
                  ? "No books match these filters."
                  : "No books matched this search."
              }
              description={
                filtered
                  ? "Try removing a filter or broadening your search."
                  : "Try a different description, a shorter query, or another search mode."
              }
              action={
                filtered ? (
                  <Link
                    href={clearFiltersHref}
                    className="inline-flex h-10 items-center justify-center rounded-sm bg-primary px-4 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90"
                  >
                    Clear filters
                  </Link>
                ) : undefined
              }
            />
          ) : (
            <div className="mt-2">
              {results.map((item) => (
                <BookCard
                  key={item.book.id}
                  book={item.book}
                  similarity={item.similarity}
                  matchTypes={item.matchTypes}
                />
              ))}
            </div>
          )}
        </div>
      </div>
    </section>
  )
}
