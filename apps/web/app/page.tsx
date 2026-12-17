import Link from "next/link"

import { CategoryNav } from "@/components/category-nav"
import { PopularBooks } from "@/components/popular-books"
import { SearchForm } from "@/components/search-form"
import { ErrorState } from "@/components/states"
import { getCategories, getPopularBooks } from "@/lib/api"

export const dynamic = "force-dynamic"

const exampleQueries = [
  "books about memory and attention",
  "a novel about a lighthouse keeper",
  "introduction to type systems",
  "a history of women in science",
  "essays on solitude and nature",
  "how cities shaped the modern world",
]

export default async function HomePage() {
  const [categoriesResult, popularResult] = await Promise.allSettled([
    getCategories(),
    getPopularBooks({ limit: 6 }),
  ])

  return (
    <div className="mx-auto max-w-6xl px-4 py-10 sm:px-6 sm:py-14 lg:px-8">
      <section aria-labelledby="home-title" className="max-w-3xl">
        <p className="text-xs font-semibold tracking-widest text-muted-foreground uppercase">
          Book discovery
        </p>
        <h1
          id="home-title"
          className="mt-3 font-serif text-4xl text-foreground sm:text-5xl"
        >
          Find books by meaning, not just keywords.
        </h1>
        <p className="mt-4 max-w-2xl text-base text-muted-foreground">
          Describe what you want to read, search an exact title or ISBN, or
          browse the catalog by category.
        </p>
      </section>

      <section aria-label="Search the catalog" className="mt-8 max-w-3xl">
        <SearchForm />
      </section>

      <section aria-labelledby="examples-title" className="mt-8 max-w-3xl">
        <h2
          id="examples-title"
          className="font-sans text-xs font-semibold tracking-widest text-muted-foreground uppercase"
        >
          Try a search
        </h2>
        <ul className="mt-3 flex flex-wrap gap-2">
          {exampleQueries.map((query) => (
            <li key={query}>
              <Link
                href={`/search?q=${encodeURIComponent(query)}`}
                className="inline-flex rounded-sm border border-border bg-surface px-3 py-1.5 text-sm text-foreground transition-colors hover:border-accent hover:text-accent"
              >
                {query}
              </Link>
            </li>
          ))}
        </ul>
      </section>

      <section aria-labelledby="categories-title" className="mt-12">
        <h2 id="categories-title" className="font-serif text-2xl text-foreground">
          Browse by category
        </h2>
        <div className="mt-4">
          {categoriesResult.status === "fulfilled" ? (
            <CategoryNav categories={categoriesResult.value.categories} />
          ) : (
            <ErrorState
              title="Categories unavailable"
              description="We could not load the category list right now."
              retryHref="/"
              retryLabel="Reload"
            />
          )}
        </div>
      </section>

      <section aria-labelledby="popular-title" className="mt-12">
        <h2 id="popular-title" className="font-serif text-2xl text-foreground">
          Popular books
        </h2>
        <div className="mt-4">
          {popularResult.status === "fulfilled" ? (
            <PopularBooks
              basis={popularResult.value.basis}
              items={popularResult.value.items}
            />
          ) : (
            <ErrorState
              title="Popular books unavailable"
              description="We could not load the popular books list right now."
              retryHref="/"
              retryLabel="Reload"
            />
          )}
        </div>
      </section>

      <section className="mt-12 max-w-3xl border-t border-border pt-6">
        <h2 className="font-sans text-sm font-semibold text-foreground">
          How search works
        </h2>
        <p className="mt-2 text-sm text-muted-foreground">
          Auto checks for an exact title or ISBN first, then blends meaning and
          keyword matches. Keyword searches text only. Meaning searches by
          embedding similarity. Similarity is shown as a decimal model score,
          never as a probability or match percentage.
        </p>
      </section>
    </div>
  )
}
