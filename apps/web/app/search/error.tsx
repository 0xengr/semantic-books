"use client"

import { useEffect } from "react"

import { ErrorState } from "@/components/states"

export default function SearchError({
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
        title="Could not load search results"
        description="The catalog search service is unavailable right now. Your query and filters are preserved in the URL."
        onRetry={retry}
        retryLabel="Try again"
      />
    </div>
  )
}
