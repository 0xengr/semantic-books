import Link from "next/link"

import type { SimilarBookItem } from "@semantic-books/schemas"

import { cn } from "../lib/utils"
import { BookCover } from "./book-cover"
import {
  SIMILARITY_EXPLANATION,
  SimilarityIndicator,
} from "./similarity-indicator"

type SimilarBooksProps = {
  items: SimilarBookItem[]
  unavailable?: boolean
  className?: string
}

export function SimilarBooks({
  items,
  unavailable = false,
  className,
}: SimilarBooksProps) {
  return (
    <section
      aria-labelledby="similar-books-title"
      className={cn(className)}
    >
      <h2
        id="similar-books-title"
        className="font-serif text-2xl text-foreground"
      >
        Similar books
      </h2>
      <p className="mt-2 max-w-prose text-sm text-muted-foreground">
        {SIMILARITY_EXPLANATION}
      </p>

      {unavailable ? (
        <p
          role="alert"
          className="mt-4 rounded-sm border border-border bg-surface p-4 text-sm text-muted-foreground"
        >
          Similar books could not be loaded right now.
        </p>
      ) : items.length === 0 ? (
        <p
          role="status"
          className="mt-4 rounded-sm border border-border bg-surface p-4 text-sm text-muted-foreground"
        >
          No similar books are available right now.
        </p>
      ) : (
        <ul className="mt-5 grid grid-cols-2 gap-x-5 gap-y-8 sm:grid-cols-3">
          {items.map((item) => (
            <li key={item.book.id} className="min-w-0">
              <Link
                href={`/books/${item.book.id}`}
                className="group block rounded-sm"
              >
                <BookCover
                  title={item.book.title}
                  coverUrl={item.book.coverUrl}
                  size="full"
                />
                <p className="mt-2 line-clamp-2 font-serif text-base leading-snug font-semibold text-foreground group-hover:text-accent group-hover:underline group-hover:underline-offset-4">
                  {item.book.title}
                </p>
                <p className="mt-1 line-clamp-1 text-xs text-muted-foreground">
                  {item.book.authors.join(", ")}
                </p>
              </Link>
              <SimilarityIndicator
                value={item.similarity}
                className="mt-2"
              />
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}
