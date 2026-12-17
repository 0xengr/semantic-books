import { cn } from "../lib/utils"

export const SIMILARITY_EXPLANATION =
  "Model similarity — how close this book is to your query in embedding space. It is not a probability or a match percentage."

export function formatSimilarity(value: number) {
  const clamped = Math.max(-1, Math.min(1, value))
  const normalized = Object.is(clamped, -0) ? 0 : clamped
  return normalized.toFixed(2)
}

type SimilarityIndicatorProps = {
  value: number
  note?: string
  className?: string
}

export function SimilarityIndicator({
  value,
  note = "not a probability or a match percentage.",
  className,
}: SimilarityIndicatorProps) {
  return (
    <p
      className={cn(
        "flex flex-wrap items-baseline gap-x-2 gap-y-0.5 text-xs text-muted-foreground",
        className
      )}
    >
      <span className="font-medium text-foreground">Model similarity</span>
      <span className="font-mono text-sm tabular-nums text-foreground">
        {formatSimilarity(value)}
      </span>
      <span>— {note}</span>
    </p>
  )
}
