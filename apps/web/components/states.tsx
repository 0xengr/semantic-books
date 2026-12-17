"use client"

import Link from "next/link"
import type { ReactNode } from "react"

import { cn } from "../lib/utils"

function SkeletonRow() {
  return (
    <div
      aria-hidden="true"
      className="flex gap-4 border-b border-border py-5 last:border-b-0"
    >
      <div className="aspect-book w-16 shrink-0 rounded-sm bg-muted sm:w-20" />
      <div className="min-w-0 flex-1 space-y-3">
        <div className="h-5 w-3/4 rounded-sm bg-muted" />
        <div className="h-4 w-1/3 rounded-sm bg-muted" />
        <div className="space-y-2">
          <div className="h-3 w-full rounded-sm bg-muted" />
          <div className="h-3 w-5/6 rounded-sm bg-muted" />
        </div>
      </div>
    </div>
  )
}

type LoadingStateProps = {
  label?: string
  count?: number
  className?: string
}

export function LoadingState({
  label = "Loading books…",
  count = 5,
  className,
}: LoadingStateProps) {
  return (
    <div
      role="status"
      aria-live="polite"
      aria-busy="true"
      className={cn(className)}
    >
      <span className="sr-only">{label}</span>
      <div className="animate-pulse">
        {Array.from({ length: count }, (_, index) => (
          <SkeletonRow key={index} />
        ))}
      </div>
    </div>
  )
}

type EmptyStateProps = {
  title: string
  description?: string
  action?: ReactNode
  className?: string
}

export function EmptyState({
  title,
  description,
  action,
  className,
}: EmptyStateProps) {
  return (
    <div
      role="status"
      className={cn(
        "rounded-sm border border-border bg-surface p-6 sm:p-8",
        className
      )}
    >
      <p className="font-serif text-xl font-semibold text-foreground">{title}</p>
      {description && (
        <p className="mt-2 max-w-prose text-sm text-muted-foreground">
          {description}
        </p>
      )}
      {action && <div className="mt-4">{action}</div>}
    </div>
  )
}

type ErrorStateProps = {
  title?: string
  description?: string
  onRetry?: () => void
  retryHref?: string
  retryLabel?: string
  className?: string
}

const retryClasses =
  "inline-flex h-10 items-center justify-center rounded-sm bg-primary px-4 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90"

export function ErrorState({
  title = "Something went wrong",
  description = "We could not load this content. Please try again.",
  onRetry,
  retryHref,
  retryLabel = "Try again",
  className,
}: ErrorStateProps) {
  return (
    <div
      role="alert"
      className={cn(
        "rounded-sm border border-border bg-surface p-6 sm:p-8",
        className
      )}
    >
      <p className="font-serif text-xl font-semibold text-foreground">{title}</p>
      <p className="mt-2 max-w-prose text-sm text-muted-foreground">
        {description}
      </p>
      {onRetry && (
        <button type="button" onClick={onRetry} className={cn(retryClasses, "mt-4")}>
          {retryLabel}
        </button>
      )}
      {!onRetry && retryHref && (
        <Link href={retryHref} className={cn(retryClasses, "mt-4")}>
          {retryLabel}
        </Link>
      )}
    </div>
  )
}
