import { CalendarIcon } from "@phosphor-icons/react";

import { Badge, type BadgeProps } from "@/shared/ui/badge";

interface MediaBadgeDateProps extends Omit<BadgeProps, "children"> {
  date?: string | null;
  /** Show year only instead of full locale date. */
  yearOnly?: boolean;
}

/** TMDB dates are `YYYY-MM-DD`; parse them locally so UTC does not shift the day. */
function parseMediaDate(date: string): Date | null {
  const match = /^(\d{4})-(\d{2})(?:-(\d{2}))?/.exec(date);
  if (match) return new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3] ?? 1));
  const parsed = new Date(date);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

export function MediaBadgeDate({
  date,
  yearOnly = false,
  variant = "glass",
  className,
  ...props
}: MediaBadgeDateProps) {
  if (!date) return null;

  const parsed = parseMediaDate(date);
  if (!parsed) return null;

  const label = yearOnly
    ? String(parsed.getFullYear())
    : parsed.toLocaleDateString(undefined, {
        day: "2-digit",
        month: "long",
        year: "numeric",
      });

  return (
    <Badge variant={variant} className={className} {...props}>
      {!yearOnly && <CalendarIcon />}
      {label}
    </Badge>
  );
}
