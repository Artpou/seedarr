import { cn } from "@/lib/utils";

export function ImdbLogo({ className }: { className?: string }) {
  return <img src="/ratings/imdb.png" alt="IMDb" className={cn("h-3.5 w-auto shrink-0", className)} />;
}

export function TmdbLogo({ className }: { className?: string }) {
  return <img src="/ratings/tmdb.png" alt="TMDB" className={cn("h-3.5 w-auto shrink-0", className)} />;
}

/** Letterboxd's three dots on their grey, in the same block shape as the IMDb logo. */
export function LetterboxdLogo({ className }: { className?: string }) {
  return (
    <svg viewBox="198 39 600 300" className={cn("h-7 w-auto shrink-0", className)} role="img" aria-label="Letterboxd">
      <rect x="198" y="39" width="600" height="300" rx="40" fill="#556677" />
      <circle cx="333" cy="189" r="97" fill="#ff8000" />
      <circle cx="663" cy="189" r="97" fill="#40bcf4" />
      <circle cx="498" cy="189" r="97" fill="#00e054" />
      <path
        d="M415.5 138a97 97 0 0 1 0 102a97 97 0 0 1 0-102zM580.5 138a97 97 0 0 1 0 102a97 97 0 0 1 0-102z"
        fill="#fff"
      />
    </svg>
  );
}
