import { cache } from "react"
import type { Metadata } from "next"
import Link from "next/link"
import { notFound } from "next/navigation"

import { BookCover } from "@/components/book-cover"
import { EditionsList, sourceDisplayName } from "@/components/editions-list"
import { SimilarBooks } from "@/components/similar-books"
import { ApiError, getBookDetail, getSimilarBooks } from "@/lib/api"

export const dynamic = "force-dynamic"

const getCachedBook = cache((id: string) => getBookDetail(id))

type BookPageProps = {
  params: Promise<{ id: string }>
}

function formatCategoryLabel(value: string) {
  return value
    .split(/[-_\s]+/)
    .filter((part) => part !== "")
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(" ")
}

function summarizeList(items: string[], limit = 24) {
  const visible = items.slice(0, limit)
  const remaining = items.length - visible.length
  return remaining > 0
    ? `${visible.join(" · ")} · +${remaining} more`
    : visible.join(" · ")
}

function DetailRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="grid gap-0.5 sm:grid-cols-3 sm:gap-2">
      <dt className="font-medium text-foreground">{label}</dt>
      <dd className="break-words text-muted-foreground sm:col-span-2">
        {value}
      </dd>
    </div>
  )
}

export async function generateMetadata({
  params,
}: BookPageProps): Promise<Metadata> {
  const { id } = await params
  try {
    const work = await getCachedBook(id)
    return {
      title: work.title,
      description: work.description.slice(0, 160),
    }
  } catch {
    return { title: "Book" }
  }
}

export default async function BookDetailPage({ params }: BookPageProps) {
  const { id } = await params
  const [workResult, similarResult] = await Promise.allSettled([
    getCachedBook(id),
    getSimilarBooks(id, "limit=6"),
  ])

  if (workResult.status === "rejected") {
    if (workResult.reason instanceof ApiError && workResult.reason.status === 404) {
      notFound()
    }
    throw workResult.reason
  }

  const work = workResult.value
  const similarUnavailable = similarResult.status === "rejected"
  const similarItems =
    similarResult.status === "fulfilled" ? similarResult.value.results : []

  const identifiers = [
    work.identifiers.openLibraryWorkId !== undefined
      ? `Open Library: ${work.identifiers.openLibraryWorkId}`
      : null,
    work.identifiers.googleBooksId !== undefined
      ? `Google Books: ${work.identifiers.googleBooksId}`
      : null,
    work.identifiers.internetArchiveId !== undefined
      ? `Internet Archive: ${work.identifiers.internetArchiveId}`
      : null,
  ].filter((value): value is string => value !== null)

  return (
    <div className="mx-auto max-w-6xl px-4 py-8 sm:px-6 sm:py-10 lg:px-8">
      <Link
        href="/search"
        className="rounded-sm text-sm text-muted-foreground underline decoration-border underline-offset-4 hover:text-foreground hover:decoration-foreground"
      >
        ← Back to search
      </Link>

      <article className="mt-6">
        <div className="grid gap-8 md:grid-cols-3">
          <div className="md:col-span-1">
            <BookCover
              title={work.title}
              coverUrl={work.coverUrl}
              size="lg"
              priority
              className="mx-auto md:mx-0"
            />
          </div>

          <div className="min-w-0 md:col-span-2">
            {work.categories.length > 0 && (
              <p className="text-xs font-semibold tracking-widest text-muted-foreground uppercase">
                {work.categories.map(formatCategoryLabel).join(" · ")}
              </p>
            )}
            <h1 className="mt-2 font-serif text-4xl text-foreground sm:text-5xl">
              {work.title}
            </h1>
            {work.subtitle !== undefined && (
              <p className="mt-2 font-serif text-xl text-muted-foreground">
                {work.subtitle}
              </p>
            )}
            <p className="mt-3 text-base text-foreground">
              {work.authors.join(", ")}
            </p>

            <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-muted-foreground">
              {work.rating !== undefined && (
                <span>
                  {work.rating.toFixed(1)} out of 5
                  {work.ratingsCount !== undefined
                    ? ` · ${work.ratingsCount.toLocaleString("en-US")} ratings`
                    : ""}
                </span>
              )}
              {work.publishedYear !== undefined && (
                <span>Published {work.publishedYear}</span>
              )}
              {work.publisher !== undefined && <span>{work.publisher}</span>}
            </div>

            <p className="mt-6 max-w-prose text-base leading-relaxed whitespace-pre-line text-foreground">
              {work.description}
            </p>
          </div>
        </div>

        <div className="mt-10 grid gap-8 border-t border-border pt-6 sm:grid-cols-2">
          <section aria-labelledby="details-title">
            <h2
              id="details-title"
              className="font-serif text-2xl text-foreground"
            >
              Details
            </h2>
            <dl className="mt-4 space-y-3 text-sm">
              {work.publisher !== undefined && (
                <DetailRow label="Publisher" value={work.publisher} />
              )}
              {(work.publishedDate !== undefined ||
                work.publishedYear !== undefined) && (
                <DetailRow
                  label="Published"
                  value={
                    work.publishedDate ??
                    String(work.publishedYear ?? "")
                  }
                />
              )}
              <DetailRow label="Language" value={work.language} />
              {work.isbn10.length > 0 && (
                <DetailRow label="ISBN-10" value={work.isbn10.join(", ")} />
              )}
              {work.isbn13.length > 0 && (
                <DetailRow label="ISBN-13" value={work.isbn13.join(", ")} />
              )}
              {identifiers.length > 0 && (
                <DetailRow
                  label="Identifiers"
                  value={identifiers.join(" · ")}
                />
              )}
            </dl>
          </section>

          <section aria-labelledby="subjects-title">
            <h2
              id="subjects-title"
              className="font-serif text-2xl text-foreground"
            >
              Subjects &amp; categories
            </h2>
            {work.categories.length > 0 && (
              <div className="mt-4">
                <p className="text-xs font-semibold tracking-wider text-muted-foreground uppercase">
                  Categories
                </p>
                <ul className="mt-2 flex flex-wrap gap-2">
                  {work.categories.map((category) => (
                    <li key={category}>
                      <Link
                        href={`/search?category=${encodeURIComponent(category)}`}
                        className="inline-flex rounded-sm border border-border bg-surface px-2 py-1 text-xs text-foreground transition-colors hover:border-accent hover:text-accent"
                      >
                        {formatCategoryLabel(category)}
                      </Link>
                    </li>
                  ))}
                </ul>
              </div>
            )}
            {work.subjects.length > 0 && (
              <div className="mt-4">
                <p className="text-xs font-semibold tracking-wider text-muted-foreground uppercase">
                  Subjects
                </p>
                <p className="mt-1 text-sm leading-relaxed text-muted-foreground">
                  {summarizeList(work.subjects)}
                </p>
              </div>
            )}
            {work.keywords.length > 0 && (
              <div className="mt-4">
                <p className="text-xs font-semibold tracking-wider text-muted-foreground uppercase">
                  Keywords
                </p>
                <p className="mt-1 text-sm leading-relaxed text-muted-foreground">
                  {summarizeList(work.keywords, 16)}
                </p>
              </div>
            )}
          </section>
        </div>

        {work.editions.length > 0 && (
          <EditionsList
            editions={work.editions}
            workTitle={work.title}
            className="mt-10 border-t border-border pt-6"
          />
        )}

        <section
          aria-labelledby="source-title"
          className="mt-10 border-t border-border pt-6"
        >
          <h2
            id="source-title"
            className="font-serif text-2xl text-foreground"
          >
            Source &amp; provenance
          </h2>
          <dl className="mt-4 space-y-3 text-sm">
            <DetailRow
              label="Primary source"
              value={sourceDisplayName(work.source)}
            />
            {work.sourceUrl !== undefined && (
              <div className="grid gap-0.5 sm:grid-cols-3 sm:gap-2">
                <dt className="font-medium text-foreground">Source record</dt>
                <dd className="break-all text-muted-foreground sm:col-span-2">
                  <a
                    href={work.sourceUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="rounded-sm text-foreground underline decoration-border underline-offset-4 hover:decoration-foreground"
                  >
                    {work.sourceUrl}
                    <span className="sr-only"> (opens in a new tab)</span>
                  </a>
                </dd>
              </div>
            )}
            {work.attribution !== undefined && (
              <DetailRow label="Attribution" value={work.attribution} />
            )}
            {work.license !== undefined && (
              <DetailRow label="License" value={work.license} />
            )}
          </dl>

          {work.provenance.length > 0 && (
            <div className="mt-6">
              <h3 className="font-sans text-xs font-semibold tracking-wider text-muted-foreground uppercase">
                Field provenance
              </h3>
              <ul className="mt-3 space-y-3">
                {work.provenance.map((entry, index) => (
                  <li
                    key={`${entry.source}-${entry.sourceId}-${index}`}
                    className="rounded-sm border border-border bg-surface p-4 text-sm break-words"
                  >
                    <p className="font-medium text-foreground">
                      {sourceDisplayName(entry.source)}{" "}
                      <span className="font-normal text-muted-foreground">
                        ({entry.sourceId})
                      </span>
                    </p>
                    {entry.fields.length > 0 && (
                      <p className="mt-1 text-muted-foreground">
                        Fields: {entry.fields.join(", ")}
                      </p>
                    )}
                    {entry.sourceUrl !== undefined && (
                      <p className="mt-1">
                        <a
                          href={entry.sourceUrl}
                          target="_blank"
                          rel="noreferrer"
                          className="rounded-sm text-foreground underline decoration-border underline-offset-4 hover:decoration-foreground"
                        >
                          View source record
                          <span className="sr-only"> (opens in a new tab)</span>
                        </a>
                      </p>
                    )}
                    {entry.attribution !== undefined && (
                      <p className="mt-1 text-muted-foreground">
                        Attribution: {entry.attribution}
                      </p>
                    )}
                    {entry.license !== undefined && (
                      <p className="mt-1 text-muted-foreground">
                        License: {entry.license}
                      </p>
                    )}
                  </li>
                ))}
              </ul>
            </div>
          )}
        </section>

        <SimilarBooks
          items={similarItems}
          unavailable={similarUnavailable}
          className="mt-10 border-t border-border pt-6"
        />
      </article>
    </div>
  )
}
