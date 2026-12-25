import { cn } from "@/lib/utils";

/** Wordmarks drawn for badge size: the official artwork is unreadable at 14px high. */
export function ImdbLogo({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 32 16" className={cn("h-3.5 w-7 shrink-0", className)} role="img" aria-label="IMDb">
      <rect width="32" height="16" rx="3" fill="#f5c518" />
      <text x="16" y="12" textAnchor="middle" fontSize="11" fontWeight="900" fontFamily="Arial, sans-serif" fill="#000">
        IMDb
      </text>
    </svg>
  );
}

export function TmdbLogo({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 36 16" className={cn("h-3.5 w-8 shrink-0", className)} role="img" aria-label="TMDB">
      <rect width="36" height="16" rx="3" fill="#01b4e4" />
      <text
        x="18"
        y="12"
        textAnchor="middle"
        fontSize="10"
        fontWeight="900"
        fontFamily="Arial, sans-serif"
        fill="#032541"
      >
        TMDB
      </text>
    </svg>
  );
}
