export default function BookLoading() {
  return (
    <div
      role="status"
      aria-live="polite"
      aria-busy="true"
      className="mx-auto max-w-6xl px-4 py-8 sm:px-6 sm:py-10 lg:px-8"
    >
      <span className="sr-only">Loading book details</span>
      <div aria-hidden="true" className="animate-pulse">
        <div className="h-4 w-24 rounded-sm bg-muted" />
        <div className="mt-6 grid gap-8 md:grid-cols-3">
          <div className="aspect-book w-48 rounded-sm bg-muted sm:w-64 md:col-span-1" />
          <div className="space-y-4 md:col-span-2">
            <div className="h-4 w-32 rounded-sm bg-muted" />
            <div className="h-10 w-3/4 rounded-sm bg-muted" />
            <div className="h-4 w-1/2 rounded-sm bg-muted" />
            <div className="h-4 w-1/3 rounded-sm bg-muted" />
            <div className="space-y-2 pt-4">
              <div className="h-4 w-full rounded-sm bg-muted" />
              <div className="h-4 w-5/6 rounded-sm bg-muted" />
              <div className="h-4 w-2/3 rounded-sm bg-muted" />
            </div>
          </div>
        </div>

        <div className="mt-10 grid gap-8 border-t border-border pt-6 sm:grid-cols-2">
          <div className="space-y-3">
            <div className="h-7 w-32 rounded-sm bg-muted" />
            <div className="h-4 w-full rounded-sm bg-muted" />
            <div className="h-4 w-4/5 rounded-sm bg-muted" />
          </div>
          <div className="space-y-3">
            <div className="h-7 w-40 rounded-sm bg-muted" />
            <div className="h-4 w-full rounded-sm bg-muted" />
            <div className="h-4 w-3/4 rounded-sm bg-muted" />
          </div>
        </div>

        <div className="mt-10 border-t border-border pt-6">
          <div className="h-7 w-36 rounded-sm bg-muted" />
          <div className="mt-5 grid grid-cols-2 gap-5 sm:grid-cols-3">
            {Array.from({ length: 3 }, (_, index) => (
              <div key={index} className="space-y-2">
                <div className="aspect-book w-full rounded-sm bg-muted" />
                <div className="h-4 w-3/4 rounded-sm bg-muted" />
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  )
}
