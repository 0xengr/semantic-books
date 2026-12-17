import { LoadingState } from "@/components/states"

export default function SearchLoading() {
  return (
    <div className="mx-auto max-w-6xl px-4 py-8 sm:px-6 sm:py-10 lg:px-8">
      <div className="max-w-3xl">
        <p className="text-xs font-semibold tracking-widest text-muted-foreground uppercase">
          Catalog search
        </p>
        <h1 className="mt-2 font-serif text-3xl text-foreground sm:text-4xl">
          Search the catalog
        </h1>
      </div>
      <div className="mt-8">
        <LoadingState label="Searching the catalog" count={5} />
      </div>
    </div>
  )
}
