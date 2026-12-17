import type { Edition, SourceName } from "@semantic-books/schemas"

import { cn } from "../lib/utils"
import { BookCover } from "./book-cover"

export function sourceDisplayName(source: SourceName | string) {
  if (source === "open_library") {
    return "Open Library"
  }
  if (source === "google_books") {
    return "Google Books"
  }
  return source
}

type EditionsListProps = {
  editions: Edition[]
  workTitle?: string
  className?: string
}

export function EditionsList({
  editions,
  workTitle,
  className,
}: EditionsListProps) {
  if (editions.length === 0) {
    return null
  }

  return (
    <section aria-labelledby="editions-title" className={cn(className)}>
      <h2 id="editions-title" className="font-serif text-2xl text-foreground">
        Editions
      </h2>
      <ul className="mt-4 divide-y divide-border border-t border-border">
        {editions.map((edition) => {
          const title = edition.title ?? workTitle ?? "Edition"
          const publication = [edition.publisher, edition.publishedDate]
            .filter((value): value is string => value !== undefined)
            .join(" · ")

          return (
            <li key={edition.editionId} className="flex gap-4 py-4">
              <BookCover
                title={title}
                coverUrl={edition.coverUrl}
                size="sm"
                decorative
              />
              <div className="min-w-0 flex-1">
                <p className="font-serif text-base font-semibold text-foreground">
                  {title}
                </p>
                {publication !== "" && (
                  <p className="mt-1 text-sm text-muted-foreground">
                    {publication}
                  </p>
                )}
                {edition.isbn13.length > 0 && (
                  <p className="mt-1 text-xs break-words text-muted-foreground">
                    ISBN-13: {edition.isbn13.join(", ")}
                  </p>
                )}
                {edition.isbn10.length > 0 && (
                  <p className="mt-1 text-xs break-words text-muted-foreground">
                    ISBN-10: {edition.isbn10.join(", ")}
                  </p>
                )}
                <p className="mt-1 text-xs text-muted-foreground">
                  Source: {sourceDisplayName(edition.source)}
                  {edition.sourceUrl !== undefined && (
                    <>
                      {" · "}
                      <a
                        href={edition.sourceUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="rounded-sm text-foreground underline decoration-border underline-offset-4 hover:decoration-foreground"
                      >
                        View source record
                        <span className="sr-only"> (opens in a new tab)</span>
                      </a>
                    </>
                  )}
                </p>
              </div>
            </li>
          )
        })}
      </ul>
    </section>
  )
}
