import Link from "next/link"

import type { BookSummary, PopularBasis } from "@semantic-books/schemas"

import { cn } from "../lib/utils"
import { BookCover } from "./book-cover"

export function popularBasisLabel(basis: PopularBasis) {
  return basis === "bayesian_rating"
    ? "Popular by reader ratings."
    : "Most rated books (popular rating data is limited)."
}

type PopularBooksProps = {
  basis: PopularBasis
  items: BookSummary[]
  className?: string
}

export function PopularBooks({
  basis,
  items,
  className,
}: PopularBooksProps) {
  if (items.length === 0) {
    return (
      <p className="text-sm text-muted-foreground">
        Popular books are not available right now.
      </p>
    )
  }

  return (
    <div className={cn(className)}>
      <p className="text-sm text-muted-foreground">{popularBasisLabel(basis)}</p>
      <ol className="mt-4 grid grid-cols-2 gap-x-5 gap-y-8 sm:grid-cols-3 lg:grid-cols-6">
        {items.map((book) => (
          <li key={book.id} className="min-w-0">
            <Link href={`/books/${book.id}`} className="group block rounded-sm">
              <BookCover
                title={book.title}
                coverUrl={book.coverUrl}
                size="full"
                decorative
              />
              <p className="mt-2 line-clamp-2 font-serif text-base leading-snug font-semibold text-foreground group-hover:text-accent group-hover:underline group-hover:underline-offset-4">
                {book.title}
              </p>
              <p className="mt-1 line-clamp-1 text-xs text-muted-foreground">
                {book.authors.join(", ")}
              </p>
            </Link>
          </li>
        ))}
      </ol>
    </div>
  )
}
