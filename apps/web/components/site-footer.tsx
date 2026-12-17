import Link from "next/link"

export function SiteFooter() {
  return (
    <footer className="border-t border-border bg-background">
      <div className="mx-auto grid max-w-6xl gap-8 px-4 py-8 sm:grid-cols-2 sm:px-6 lg:grid-cols-3 lg:px-8">
        <div className="max-w-sm">
          <p className="font-serif text-lg font-semibold text-foreground">
            Semantic Books
          </p>
          <p className="mt-2 text-sm text-muted-foreground">
            An editorial catalog for finding books by meaning, exact title, or
            ISBN.
          </p>
        </div>

        <nav aria-label="Data sources">
          <h2 className="font-sans text-xs font-semibold tracking-wider text-muted-foreground uppercase">
            Data sources
          </h2>
          <ul className="mt-3 space-y-2 text-sm">
            <li>
              <a
                href="https://openlibrary.org"
                className="rounded-sm text-foreground underline decoration-border underline-offset-4 hover:decoration-foreground"
              >
                Open Library
              </a>
            </li>
            <li>
              <a
                href="https://books.google.com"
                className="rounded-sm text-foreground underline decoration-border underline-offset-4 hover:decoration-foreground"
              >
                Google Books
              </a>
            </li>
          </ul>
        </nav>

        <div className="text-sm text-muted-foreground">
          <h2 className="font-sans text-xs font-semibold tracking-wider text-muted-foreground uppercase">
            About this catalog
          </h2>
          <p className="mt-3">
            Metadata and cover images come from Open Library and Google Books.
            See each book record for source attribution and license details.
          </p>
          <Link
            href="/search"
            className="mt-3 inline-block rounded-sm text-foreground underline decoration-border underline-offset-4 hover:decoration-foreground"
          >
            Search the catalog
          </Link>
        </div>
      </div>
    </footer>
  )
}
