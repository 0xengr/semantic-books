"use client"

import Link from "next/link"
import { usePathname } from "next/navigation"

import { cn } from "@/lib/utils"

const navItems = [
  { href: "/", label: "Discover" },
  { href: "/search", label: "Search" },
] as const

function isActivePath(pathname: string, href: string) {
  if (href === "/") {
    return pathname === "/"
  }

  return pathname === href || pathname.startsWith(`${href}/`)
}

export function SiteHeader() {
  const pathname = usePathname()
  const isHome = pathname === "/"

  return (
    <header className="border-b border-border bg-background">
      <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-x-6 gap-y-3 px-4 py-3 sm:px-6 lg:px-8">
        <Link
          href="/"
          className="rounded-sm font-serif text-xl font-semibold tracking-tight text-foreground"
        >
          Semantic Books
        </Link>

        <nav aria-label="Primary" className="flex items-center gap-4 text-sm">
          {navItems.map((item) => {
            const active = isActivePath(pathname, item.href)

            return (
              <Link
                key={item.href}
                href={item.href}
                aria-current={active ? "page" : undefined}
                className={cn(
                  "rounded-sm py-1 text-muted-foreground transition-colors hover:text-foreground",
                  active &&
                    "font-medium text-foreground underline decoration-2 underline-offset-4"
                )}
              >
                {item.label}
              </Link>
            )
          })}
        </nav>

        {!isHome && (
          <form
            action="/search"
            method="get"
            role="search"
            aria-label="Site search"
            className="flex w-full items-center gap-2 sm:ml-auto sm:w-auto"
          >
            <label htmlFor="site-search" className="sr-only">
              Search books
            </label>
            <input
              id="site-search"
              type="search"
              name="q"
              maxLength={300}
              placeholder="Search books"
              className="h-10 min-w-0 flex-1 rounded-sm border border-input bg-surface px-3 text-sm text-foreground placeholder:text-muted-foreground sm:w-48 md:w-64"
            />
            <button
              type="submit"
              className="inline-flex h-10 shrink-0 items-center justify-center rounded-sm bg-primary px-3 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90"
            >
              Search
            </button>
          </form>
        )}
      </div>
    </header>
  )
}
