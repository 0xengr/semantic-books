"use client"

import Link from "next/link"
import { useSearchParams } from "next/navigation"

import type { Pagination as PaginationValue } from "@semantic-books/schemas"

import { buildSearchHrefWithUpdates } from "../lib/api"
import { cn } from "../lib/utils"

const linkClasses =
  "inline-flex h-10 items-center justify-center rounded-sm border border-border bg-surface px-4 text-sm font-medium text-foreground transition-colors hover:border-accent hover:text-accent"

const disabledClasses =
  "inline-flex h-10 items-center justify-center rounded-sm border border-border bg-muted px-4 text-sm font-medium text-muted-foreground"

type PaginationProps = {
  pagination: PaginationValue
  className?: string
}

export function Pagination({ pagination, className }: PaginationProps) {
  const searchParams = useSearchParams()
  const totalPages = Math.max(1, Math.ceil(pagination.total / pagination.limit))
  const hasPrevious = pagination.page > 1
  const hasNext = pagination.hasMore || pagination.page < totalPages

  if (!hasPrevious && !hasNext) {
    return null
  }

  const previousHref = buildSearchHrefWithUpdates(searchParams, {
    page: String(pagination.page - 1),
  })
  const nextHref = buildSearchHrefWithUpdates(searchParams, {
    page: String(pagination.page + 1),
  })

  return (
    <nav
      aria-label="Pagination"
      className={cn(
        "mt-6 flex flex-wrap items-center justify-between gap-4 border-t border-border pt-4",
        className
      )}
    >
      {hasPrevious ? (
        <Link href={previousHref} className={linkClasses}>
          Previous
        </Link>
      ) : (
        <span aria-disabled="true" className={disabledClasses}>
          Previous
        </span>
      )}

      <p className="text-sm text-muted-foreground">
        Page {pagination.page} of {totalPages}
      </p>

      {hasNext ? (
        <Link href={nextHref} className={linkClasses}>
          Next
        </Link>
      ) : (
        <span aria-disabled="true" className={disabledClasses}>
          Next
        </span>
      )}
    </nav>
  )
}
