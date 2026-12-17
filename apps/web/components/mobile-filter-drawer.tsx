"use client"

import { useCallback, useEffect, useRef, useState } from "react"

import type { Category, SearchFilters as SearchFiltersValue } from "@semantic-books/schemas"

import { countActiveFilters } from "../lib/api"
import { cn } from "../lib/utils"
import { SearchFilters } from "./search-filters"

const FOCUSABLE_SELECTOR =
  'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'

type MobileFilterDrawerProps = {
  filters: SearchFiltersValue
  categories: Category[]
  activeFilterCount?: number
  className?: string
}

export function MobileFilterDrawer({
  filters,
  categories,
  activeFilterCount,
  className,
}: MobileFilterDrawerProps) {
  const [open, setOpen] = useState(false)
  const triggerRef = useRef<HTMLButtonElement>(null)
  const dialogRef = useRef<HTMLDivElement>(null)
  const closeButtonRef = useRef<HTMLButtonElement>(null)
  const count = activeFilterCount ?? countActiveFilters(filters)

  const close = useCallback(() => {
    setOpen(false)
  }, [])

  useEffect(() => {
    if (!open) {
      return
    }

    const dialog = dialogRef.current
    const trigger = triggerRef.current
    if (dialog !== null) {
      const firstFocusable =
        dialog.querySelector<HTMLElement>(FOCUSABLE_SELECTOR)
      ;(closeButtonRef.current ?? firstFocusable ?? dialog).focus()
    }

    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        event.preventDefault()
        close()
        return
      }

      if (event.key !== "Tab" || dialogRef.current === null) {
        return
      }

      const focusable = Array.from(
        dialogRef.current.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)
      ).filter(
        (element) =>
          !element.hasAttribute("disabled") &&
          element.getAttribute("aria-hidden") !== "true"
      )

      if (focusable.length === 0) {
        event.preventDefault()
        dialogRef.current.focus()
        return
      }

      const first = focusable[0]
      const last = focusable[focusable.length - 1]
      if (first === undefined || last === undefined) {
        return
      }

      const active = document.activeElement
      if (event.shiftKey) {
        if (active === first || active === dialogRef.current) {
          event.preventDefault()
          last.focus()
        }
      } else if (active === last) {
        event.preventDefault()
        first.focus()
      }
    }

    document.addEventListener("keydown", onKeyDown)
    const previousOverflow = document.body.style.overflow
    document.body.style.overflow = "hidden"

    return () => {
      document.removeEventListener("keydown", onKeyDown)
      document.body.style.overflow = previousOverflow
      trigger?.focus()
    }
  }, [open, close])

  return (
    <div className={cn("lg:hidden", className)}>
      <button
        ref={triggerRef}
        type="button"
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls="mobile-filter-drawer"
        onClick={() => setOpen(true)}
        className="inline-flex h-10 items-center gap-2 rounded-sm border border-border bg-surface px-3 text-sm font-medium text-foreground transition-colors hover:border-accent hover:text-accent"
      >
        Filters
        {count > 0 && (
          <span className="inline-flex min-w-5 items-center justify-center rounded-sm bg-primary px-1.5 font-mono text-xs text-primary-foreground">
            {count}
          </span>
        )}
      </button>

      {open && (
        <>
          <div
            aria-hidden="true"
            onClick={close}
            className="fixed inset-0 z-40 bg-foreground/40"
          />
          <div
            id="mobile-filter-drawer"
            ref={dialogRef}
            role="dialog"
            aria-modal="true"
            aria-labelledby="mobile-filter-drawer-title"
            tabIndex={-1}
            className="fixed inset-y-0 right-0 z-50 flex w-11/12 max-w-sm flex-col overflow-y-auto border-l border-border bg-background p-5 shadow-lg"
          >
            <div className="flex items-center justify-between gap-4 border-b border-border pb-4">
              <h2
                id="mobile-filter-drawer-title"
                className="font-serif text-xl text-foreground"
              >
                Filters
              </h2>
              <button
                ref={closeButtonRef}
                type="button"
                onClick={close}
                className="inline-flex h-10 items-center justify-center rounded-sm border border-border bg-surface px-3 text-sm font-medium text-foreground transition-colors hover:border-accent hover:text-accent"
              >
                Close
              </button>
            </div>
            <SearchFilters
              filters={filters}
              categories={categories}
              idPrefix="drawer"
              onApplied={close}
              className="mt-4"
            />
          </div>
        </>
      )}
    </div>
  )
}
