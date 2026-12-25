import { cn } from "@/lib/utils";

export function ImdbLogo({ className }: { className?: string }) {
  return <img src="/ratings/imdb.png" alt="IMDb" className={cn("h-3.5 w-auto shrink-0", className)} />;
}

export function TmdbLogo({ className }: { className?: string }) {
  return <img src="/ratings/tmdb.png" alt="TMDB" className={cn("h-3.5 w-auto shrink-0", className)} />;
}
