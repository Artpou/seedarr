import type { ComponentProps } from "react";

import { cn } from "@/lib/utils";
import { Badge } from "@/shared/ui/badge";

type BadgeProps = ComponentProps<typeof Badge>;

type GenreLike = string | { id?: number; name?: string | null };

interface MediaBadgeGenreProps extends Omit<BadgeProps, "children"> {
  genre?: GenreLike | null;
  /** Lime hover so the badge reads as a link to that genre. */
  interactive?: boolean;
}

function genreLabel(genre: GenreLike): string | null {
  if (typeof genre === "string") return genre || null;
  return genre.name || null;
}

export function MediaBadgeGenre({
  genre,
  variant = "outline",
  interactive = false,
  className,
  ...props
}: MediaBadgeGenreProps) {
  const label = genre ? genreLabel(genre) : null;
  if (!label) return null;

  return (
    <Badge
      variant={variant}
      className={cn(
        interactive && "cursor-pointer transition-all duration-200 hover:bg-primary hover:text-primary-foreground",
        className,
      )}
      {...props}
    >
      {label}
    </Badge>
  );
}
