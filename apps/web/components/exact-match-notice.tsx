import Link from "next/link"

import type { ExactMatch } from "@semantic-books/schemas"

type ExactMatchNoticeProps = {
  exactMatch: ExactMatch
  clearFiltersHref?: string
  className?: string
}

export function ExactMatchNotice({
  exactMatch,
  clearFiltersHref = "/search",
  className,
}: ExactMatchNoticeProps) {
  if (exactMatch.status === "not_applicable") {
    return null
  }

  if (exactMatch.status === "matched") {
    return (
      <div
        role="status"
        className={
          "rounded-sm border border-accent/40 bg-surface p-4 text-sm " +
          (className ?? "")
        }
      >
        <p className="font-medium text-foreground">Exact match found</p>
        <p className="mt-1 text-muted-foreground">
          The exact title or ISBN match appears first in the results.
        </p>
      </div>
    )
  }

  if (exactMatch.status === "not_in_catalog") {
    return (
      <div
        role="status"
        className={
          "rounded-sm border border-border bg-surface p-4 text-sm " +
          (className ?? "")
        }
      >
        <p className="font-medium text-foreground">Not in catalog</p>
        <p className="mt-1 text-muted-foreground">
          We could not find an exact title or ISBN match for your query. The
          books below are alternatives ranked by meaning and keyword relevance.
        </p>
      </div>
    )
  }

  return (
    <div
      role="status"
      className={
        "rounded-sm border border-accent/40 bg-surface p-4 text-sm " +
        (className ?? "")
      }
    >
      <p className="font-medium text-foreground">Excluded by filters</p>
      <p className="mt-1 text-muted-foreground">
        This book exists in the catalog, but the active filters exclude it.
      </p>
      <Link
        href={clearFiltersHref}
        className="mt-3 inline-flex h-10 items-center justify-center rounded-sm bg-primary px-4 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90"
      >
        Clear filters
      </Link>
    </div>
  )
}
