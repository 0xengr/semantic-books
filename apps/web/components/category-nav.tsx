import Link from "next/link"

import type { Category } from "@semantic-books/schemas"

import { cn } from "../lib/utils"

type CategoryNavProps = {
  categories: Category[]
  className?: string
}

export function CategoryNav({ categories, className }: CategoryNavProps) {
  if (categories.length === 0) {
    return (
      <p className="text-sm text-muted-foreground">
        Categories are not available right now.
      </p>
    )
  }

  return (
    <nav aria-label="Browse by category" className={cn(className)}>
      <ul className="grid grid-cols-2 gap-x-6 gap-y-1 sm:grid-cols-3 lg:grid-cols-5">
        {categories.map((category) => (
          <li key={category.slug}>
            <Link
              href={`/search?category=${encodeURIComponent(category.slug)}`}
              className="flex items-baseline justify-between gap-2 rounded-sm border-b border-border py-2 text-sm text-foreground transition-colors hover:border-accent hover:text-accent"
            >
              <span className="font-medium">{category.label}</span>
              <span className="font-mono text-xs tabular-nums text-muted-foreground">
                {category.count}
                <span className="sr-only"> books</span>
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  )
}
