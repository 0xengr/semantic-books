"use client"

import { useRouter, useSearchParams } from "next/navigation"

import type { SearchMode } from "@semantic-books/schemas"

import { buildSearchHrefWithUpdates } from "../lib/api"
import { cn } from "../lib/utils"

const modeOptions: {
  value: SearchMode
  label: string
  description: string
}[] = [
  {
    value: "auto",
    label: "Auto",
    description: "Exact match first, then meaning and keyword.",
  },
  {
    value: "lexical",
    label: "Keyword",
    description: "Exact matches and keyword text search only.",
  },
  {
    value: "semantic",
    label: "Meaning",
    description: "Semantic similarity only.",
  },
]

type SearchModeSelectProps = {
  value: SearchMode
  className?: string
}

export function SearchModeSelect({
  value,
  className,
}: SearchModeSelectProps) {
  const router = useRouter()
  const searchParams = useSearchParams()

  function selectMode(nextMode: SearchMode) {
    if (nextMode === value) {
      return
    }
    router.push(
      buildSearchHrefWithUpdates(
        searchParams,
        { mode: nextMode },
        { resetPage: true }
      ),
      { scroll: false }
    )
  }

  return (
    <fieldset className={cn("min-w-0", className)}>
      <legend className="text-xs font-semibold tracking-widest text-muted-foreground uppercase">
        Search mode
      </legend>
      <div className="mt-2 grid gap-2 sm:grid-cols-3">
        {modeOptions.map((option) => {
          const selected = value === option.value
          return (
            <label
              key={option.value}
              className={cn(
                "flex cursor-pointer items-start gap-2 rounded-sm border px-3 py-2 text-sm transition-colors",
                selected
                  ? "border-accent bg-muted"
                  : "border-border bg-surface"
              )}
            >
              <input
                type="radio"
                name="mode"
                value={option.value}
                checked={selected}
                onChange={() => selectMode(option.value)}
                className="mt-1 h-4 w-4 accent-primary"
              />
              <span className="min-w-0">
                <span className="block font-medium text-foreground">
                  {option.label}
                </span>
                <span className="mt-0.5 block text-xs text-muted-foreground">
                  {option.description}
                </span>
              </span>
            </label>
          )
        })}
      </div>
    </fieldset>
  )
}
