import Link from "next/link"

import type { BookSummary, MatchType } from "@semantic-books/schemas"

import { cn } from "../lib/utils"
import { BookCover } from "./book-cover"
import { SimilarityIndicator } from "./similarity-indicator"

type BookCardProps = {
  book: BookSummary
  similarity?: number | null
  matchTypes?: MatchType[]
  headingLevel?: "h2" | "h3"
  className?: string
}

export function BookCard({
  book,
  similarity = null,
  matchTypes = [],
  headingLevel = "h2",
  className,
}: BookCardProps) {
  const Heading = headingLevel
  const authorLabel = book.authors.join(", ")
  const ratingCount =
    book.ratingsCount != null
      ? `${book.ratingsCount.toLocaleString("en-US")} ratings`
      : null

  return (
    <article
      className={cn(
        "flex gap-4 border-b border-border py-5 first:pt-0 last:border-b-0",
        className
      )}
    >
      <BookCover title={book.title} coverUrl={book.coverUrl} size="sm" decorative />

      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2">
          <Heading className="font-serif text-lg leading-snug font-semibold text-foreground sm:text-xl">
            <Link
              href={`/books/${book.id}`}
              className="rounded-sm hover:text-accent hover:underline hover:decoration-border hover:underline-offset-4"
            >
              {book.title}
            </Link>
          </Heading>

          {matchTypes.includes("exact") && (
            <span className="shrink-0 rounded-sm border border-accent/40 px-1.5 py-0.5 text-xs font-medium text-accent">
              Exact match
            </span>
          )}
        </div>

        <p className="mt-1 text-sm text-muted-foreground">{authorLabel}</p>

        <p className="mt-2 line-clamp-3 text-sm leading-relaxed text-muted-foreground">
          {book.description}
        </p>

        <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
          {book.categories.length > 0 && (
            <span>{book.categories.join(" · ")}</span>
          )}
          {book.publishedYear != null && <span>{book.publishedYear}</span>}
          {book.rating != null && (
            <span>
              {book.rating.toFixed(1)} out of 5
              {ratingCount ? ` · ${ratingCount}` : ""}
            </span>
          )}
        </div>

        {similarity != null && (
          <SimilarityIndicator value={similarity} className="mt-3" />
        )}
      </div>
    </article>
  )
}
