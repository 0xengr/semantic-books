"use client"

import { useEffect } from "react"

import { ErrorState } from "@/components/states"

export default function BookError({
  error,
  retry,
}: {
  error: unknown
  retry: () => void
}) {
  useEffect(() => {
    console.error(error)
  }, [error])

  return (
    <div className="mx-auto max-w-3xl px-4 py-10 sm:px-6 lg:px-8">
      <ErrorState
        title="Could not load this book"
        description="The catalog service is unavailable right now. The book URL is preserved."
        onRetry={retry}
        retryLabel="Try again"
      />
    </div>
  )
}
