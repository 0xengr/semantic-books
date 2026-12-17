import { cn } from "../lib/utils"

type SearchFormProps = {
  id?: string
  label?: string
  defaultValue?: string
  placeholder?: string
  className?: string
}

export function SearchForm({
  id = "search-query",
  label = "Search the catalog",
  defaultValue = "",
  placeholder = "Describe a book, search a title, or enter an ISBN",
  className,
}: SearchFormProps) {
  return (
    <form
      action="/search"
      method="get"
      role="search"
      aria-label={label}
      className={cn("w-full", className)}
    >
      <label
        htmlFor={id}
        className="block text-sm font-medium text-foreground"
      >
        {label}
      </label>
      <div className="mt-2 flex flex-col gap-2 sm:flex-row">
        <input
          id={id}
          type="search"
          name="q"
          maxLength={300}
          defaultValue={defaultValue}
          placeholder={placeholder}
          className="h-12 min-w-0 flex-1 rounded-sm border border-input bg-surface px-4 text-base text-foreground placeholder:text-muted-foreground"
        />
        <button
          type="submit"
          className="inline-flex h-12 shrink-0 items-center justify-center rounded-sm bg-primary px-5 text-base font-medium text-primary-foreground transition-colors hover:bg-primary/90"
        >
          Search
        </button>
      </div>
      <p className="mt-2 text-xs text-muted-foreground">
        Search by natural-language description, exact title, or ISBN.
      </p>
    </form>
  )
}
