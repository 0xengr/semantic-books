"use client"

import Link from "next/link"
import { useRouter, useSearchParams } from "next/navigation"

import type { Category, SearchFilters as SearchFiltersValue } from "@semantic-books/schemas"

import {
  buildSearchHrefWithUpdates,
  countActiveFilters,
} from "../lib/api"
import { cn } from "../lib/utils"

const CURRENT_YEAR = new Date().getFullYear()

const inputClasses =
  "h-10 w-full rounded-sm border border-input bg-surface px-3 text-sm text-foreground placeholder:text-muted-foreground"

function readValue(value: FormDataEntryValue | null) {
  return typeof value === "string" && value.trim() !== ""
    ? value.trim()
    : null
}

function formatSlug(value: string) {
  return value
    .split(/[-_\s]+/)
    .filter((part) => part !== "")
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(" ")
}

type SearchFiltersProps = {
  filters: SearchFiltersValue
  categories: Category[]
  idPrefix?: string
  onApplied?: () => void
  className?: string
}

export function SearchFilters({
  filters,
  categories,
  idPrefix = "filters",
  onApplied,
  className,
}: SearchFiltersProps) {
  const router = useRouter()
  const searchParams = useSearchParams()
  const selectedCategories = filters.category ?? []
  const q = searchParams.get("q")
  const mode = searchParams.get("mode")

  const clearHref = buildSearchHrefWithUpdates(
    searchParams,
    {
      category: null,
      author: null,
      yearFrom: null,
      yearTo: null,
      minRating: null,
      maxRating: null,
    },
    { resetPage: true }
  )

  function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const formData = new FormData(event.currentTarget)
    const categories = formData
      .getAll("category")
      .filter((value): value is string => typeof value === "string")
      .filter((value) => value !== "")

    const updates = {
      category: categories.length > 0 ? categories : null,
      author: readValue(formData.get("author")),
      yearFrom: readValue(formData.get("yearFrom")),
      yearTo: readValue(formData.get("yearTo")),
      minRating: readValue(formData.get("minRating")),
      maxRating: readValue(formData.get("maxRating")),
    }

    router.push(
      buildSearchHrefWithUpdates(searchParams, updates, { resetPage: true }),
      { scroll: false }
    )
    onApplied?.()
  }

  return (
    <form
      action="/search"
      method="get"
      onSubmit={handleSubmit}
      className={cn("space-y-5", className)}
    >
      {q !== null && q !== "" && (
        <input type="hidden" name="q" value={q} />
      )}
      {mode !== null && mode !== "" && (
        <input type="hidden" name="mode" value={mode} />
      )}

      <fieldset>
        <legend className="text-sm font-medium text-foreground">
          Category
        </legend>
        {categories.length === 0 ? (
          <p className="mt-2 text-xs text-muted-foreground">
            Categories are not available right now.
          </p>
        ) : (
          <ul className="mt-2 space-y-2">
            {categories.map((category) => (
              <li key={category.slug}>
                <label
                  htmlFor={`${idPrefix}-category-${category.slug}`}
                  className="flex items-center justify-between gap-2 text-sm text-foreground"
                >
                  <span className="flex items-center gap-2">
                    <input
                      id={`${idPrefix}-category-${category.slug}`}
                      type="checkbox"
                      name="category"
                      value={category.slug}
                      defaultChecked={selectedCategories.includes(
                        category.slug
                      )}
                      className="h-4 w-4 accent-primary"
                    />
                    <span>{category.label}</span>
                  </span>
                  <span className="font-mono text-xs text-muted-foreground">
                    {category.count}
                  </span>
                </label>
              </li>
            ))}
          </ul>
        )}
      </fieldset>

      <div>
        <label
          htmlFor={`${idPrefix}-author`}
          className="block text-sm font-medium text-foreground"
        >
          Author
        </label>
        <input
          id={`${idPrefix}-author`}
          type="text"
          name="author"
          defaultValue={filters.author ?? ""}
          placeholder="Author name"
          className={cn(inputClasses, "mt-2")}
        />
      </div>

      <div className="grid grid-cols-2 gap-3">
        <div>
          <label
            htmlFor={`${idPrefix}-year-from`}
            className="block text-sm font-medium text-foreground"
          >
            Year from
          </label>
          <input
            id={`${idPrefix}-year-from`}
            type="number"
            name="yearFrom"
            min={1000}
            max={CURRENT_YEAR}
            defaultValue={filters.yearFrom ?? ""}
            className={cn(inputClasses, "mt-2")}
          />
        </div>
        <div>
          <label
            htmlFor={`${idPrefix}-year-to`}
            className="block text-sm font-medium text-foreground"
          >
            Year to
          </label>
          <input
            id={`${idPrefix}-year-to`}
            type="number"
            name="yearTo"
            min={1000}
            max={CURRENT_YEAR}
            defaultValue={filters.yearTo ?? ""}
            className={cn(inputClasses, "mt-2")}
          />
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3">
        <div>
          <label
            htmlFor={`${idPrefix}-min-rating`}
            className="block text-sm font-medium text-foreground"
          >
            Min rating
          </label>
          <input
            id={`${idPrefix}-min-rating`}
            type="number"
            name="minRating"
            min={0}
            max={5}
            step={0.1}
            defaultValue={filters.minRating ?? ""}
            className={cn(inputClasses, "mt-2")}
          />
        </div>
        <div>
          <label
            htmlFor={`${idPrefix}-max-rating`}
            className="block text-sm font-medium text-foreground"
          >
            Max rating
          </label>
          <input
            id={`${idPrefix}-max-rating`}
            type="number"
            name="maxRating"
            min={0}
            max={5}
            step={0.1}
            defaultValue={filters.maxRating ?? ""}
            className={cn(inputClasses, "mt-2")}
          />
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <button
          type="submit"
          className="inline-flex h-10 items-center justify-center rounded-sm bg-primary px-4 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90"
        >
          Apply filters
        </button>
        <Link
          href={clearHref}
          onClick={() => onApplied?.()}
          className="rounded-sm text-sm text-foreground underline decoration-border underline-offset-4 hover:decoration-foreground"
        >
          Clear filters
        </Link>
      </div>
    </form>
  )
}

type ActiveFilterSummaryProps = {
  filters: SearchFiltersValue
  categories: Category[]
  clearFiltersHref: string
  className?: string
}

export function ActiveFilterSummary({
  filters,
  categories,
  clearFiltersHref,
  className,
}: ActiveFilterSummaryProps) {
  if (countActiveFilters(filters) === 0) {
    return null
  }

  const categoryLabels = (filters.category ?? []).map((slug) => {
    const match = categories.find((category) => category.slug === slug)
    return match?.label ?? formatSlug(slug)
  })

  const years =
    filters.yearFrom !== undefined && filters.yearTo !== undefined
      ? `${filters.yearFrom}–${filters.yearTo}`
      : filters.yearFrom !== undefined
        ? `From ${filters.yearFrom}`
        : filters.yearTo !== undefined
          ? `Up to ${filters.yearTo}`
          : null

  const rating =
    filters.minRating !== undefined && filters.maxRating !== undefined
      ? `${filters.minRating}–${filters.maxRating}`
      : filters.minRating !== undefined
        ? `${filters.minRating}+`
        : filters.maxRating !== undefined
          ? `Up to ${filters.maxRating}`
          : null

  return (
    <div
      className={cn("flex flex-wrap items-center gap-2 text-xs", className)}
    >
      <span className="font-medium text-foreground">Active filters</span>
      {categoryLabels.map((label) => (
        <span
          key={label}
          className="rounded-sm border border-border bg-surface px-2 py-1 text-foreground"
        >
          {label}
        </span>
      ))}
      {filters.author !== undefined && (
        <span className="rounded-sm border border-border bg-surface px-2 py-1 text-foreground">
          Author: {filters.author}
        </span>
      )}
      {years !== null && (
        <span className="rounded-sm border border-border bg-surface px-2 py-1 text-foreground">
          Years: {years}
        </span>
      )}
      {rating !== null && (
        <span className="rounded-sm border border-border bg-surface px-2 py-1 text-foreground">
          Rating: {rating}
        </span>
      )}
      <Link
        href={clearFiltersHref}
        className="rounded-sm text-foreground underline decoration-border underline-offset-4 hover:decoration-foreground"
      >
        Clear filters
      </Link>
    </div>
  )
}
