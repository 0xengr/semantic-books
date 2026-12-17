import Image from "next/image"

import { cn } from "../lib/utils"

const sizeClasses = {
  sm: "w-16 sm:w-20",
  md: "w-20 sm:w-24",
  lg: "w-48 sm:w-64",
  full: "w-full",
} as const

type BookCoverSize = keyof typeof sizeClasses

type BookCoverProps = {
  title: string
  coverUrl?: string
  size?: BookCoverSize
  decorative?: boolean
  priority?: boolean
  className?: string
}

export function BookCover({
  title,
  coverUrl,
  size = "sm",
  decorative = false,
  priority = false,
  className,
}: BookCoverProps) {
  const sizeClass = sizeClasses[size]

  if (coverUrl) {
    return (
      <div
        className={cn(
          "relative aspect-book shrink-0 overflow-hidden rounded-sm border border-border bg-muted",
          sizeClass,
          className
        )}
      >
        <Image
          src={coverUrl}
          alt={decorative ? "" : `Cover of ${title}`}
          fill
          unoptimized
          priority={priority}
          sizes="(max-width: 640px) 64px, 160px"
          className="object-cover"
        />
      </div>
    )
  }

  return (
    <div
      role={decorative ? undefined : "img"}
      aria-label={decorative ? undefined : `Cover not available for ${title}`}
      aria-hidden={decorative ? true : undefined}
      className={cn(
        "flex aspect-book shrink-0 items-center justify-center overflow-hidden rounded-sm border border-border bg-muted p-2 text-center",
        sizeClass,
        className
      )}
    >
      <span
        aria-hidden="true"
        className="line-clamp-4 font-serif text-xs leading-tight text-muted-foreground"
      >
        {title}
      </span>
    </div>
  )
}
