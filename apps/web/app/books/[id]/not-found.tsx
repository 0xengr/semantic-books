import Link from "next/link"

export default function BookNotFound() {
  return (
    <div className="mx-auto max-w-3xl px-4 py-12 sm:px-6 lg:px-8">
      <p className="text-xs font-semibold tracking-widest text-muted-foreground uppercase">
        404
      </p>
      <h1 className="mt-3 font-serif text-4xl text-foreground">
        Book not found
      </h1>
      <p className="mt-4 max-w-prose text-base text-muted-foreground">
        This book is not in the catalog. It may have been removed, or the link
        may be incorrect.
      </p>
      <div className="mt-6 flex flex-wrap gap-3">
        <Link
          href="/search"
          className="inline-flex h-10 items-center justify-center rounded-sm bg-primary px-4 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90"
        >
          Search the catalog
        </Link>
        <Link
          href="/"
          className="inline-flex h-10 items-center justify-center rounded-sm border border-border bg-surface px-4 text-sm font-medium text-foreground transition-colors hover:border-accent hover:text-accent"
        >
          Back to home
        </Link>
      </div>
    </div>
  )
}
