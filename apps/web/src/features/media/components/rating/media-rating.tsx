import { type ReactNode, useState } from "react";

import { useLingui } from "@lingui/react/macro";
import { StarIcon } from "@phosphor-icons/react";
import type { Media } from "@seedarr/sdk";

import { cn } from "@/lib/utils";

import { MediaReview } from "@/features/media/components/media-review";
import { ImdbLogo, TmdbLogo } from "@/features/media/components/rating/rating-source-logo";

interface MediaRatingProps {
  /** Display value already on the target scale (e.g. 8.1 for /10, 4.0 for /5). */
  value: number;
  max: number;
  icon: ReactNode;
  className?: string;
  href?: string | null;
  onClick?: () => void;
  meta?: ReactNode;
}

function RatingBody({ value, max, icon, meta }: Omit<MediaRatingProps, "className" | "href" | "onClick">) {
  return (
    <div className="flex items-center gap-2.5">
      {icon}
      <div className="flex flex-col leading-none gap-0.5">
        <div className="flex items-baseline gap-0.5">
          <span className="text-2xl font-bold tabular-nums text-foreground">
            {value.toLocaleString(undefined, { minimumFractionDigits: 1, maximumFractionDigits: 1 })}
          </span>
          <span className="text-sm text-muted-foreground">/{max}</span>
        </div>
        {meta ? <span className="text-xs text-muted-foreground">{meta}</span> : null}
      </div>
    </div>
  );
}

/** Shared score block (source icon + value/max). */
function MediaRating({ value, max, icon, className, href, onClick, meta }: MediaRatingProps) {
  const body = <RatingBody value={value} max={max} icon={icon} meta={meta} />;

  if (onClick) {
    return (
      <button type="button" onClick={onClick} className={cn("inline-flex flex-col gap-1.5 text-left", className)}>
        {body}
      </button>
    );
  }

  if (href) {
    return (
      <a
        href={href}
        target="_blank"
        rel="noopener noreferrer"
        className={cn("inline-flex flex-col gap-1.5 group", className)}
      >
        {body}
      </a>
    );
  }

  return <div className={cn("inline-flex flex-col gap-1.5", className)}>{body}</div>;
}

interface MediaRatingTmdbProps {
  score: number | null | undefined;
  tmdbId: number | string;
  type: "movie" | "tv";
  className?: string;
}

export function MediaRatingTmdb({ score, tmdbId, type, className }: MediaRatingTmdbProps) {
  if (score == null || score <= 0) return null;

  return (
    <MediaRating
      value={score / 2}
      max={5}
      icon={<TmdbLogo className="h-7" />}
      href={`https://www.themoviedb.org/${type}/${tmdbId}`}
      className={className}
    />
  );
}

interface MediaRatingImdbProps {
  rating: number | null | undefined;
  imdbId?: string | null;
  className?: string;
}

export function MediaRatingImdb({ rating, imdbId, className }: MediaRatingImdbProps) {
  if (rating == null || rating <= 0) return null;

  return (
    <MediaRating
      value={rating / 2}
      max={5}
      icon={<ImdbLogo className="h-7" />}
      href={imdbId ? `https://www.imdb.com/title/${imdbId}` : null}
      className={className}
    />
  );
}

/** Letterboxd publishes no score we can read: the logo only links to the film page. */
export function MediaLinkLetterboxd({ tmdbId }: { tmdbId: number | string }) {
  return (
    <a href={`https://letterboxd.com/tmdb/${tmdbId}`} target="_blank" rel="noopener noreferrer" className="group">
      <img src="/profile/letterboxd.png" alt="Letterboxd" className="size-7 shrink-0 rounded-full" />
    </a>
  );
}

interface MediaRatingUserProps {
  media: Media;
  className?: string;
}

/** Dedicated user rating action — always visible on detail pages. */
export function MediaRatingUser({ media, className }: MediaRatingUserProps) {
  const { t } = useLingui();
  const [open, setOpen] = useState(false);
  const score = media.userScore != null && media.userScore > 0 ? media.userScore : null;

  if (score == null || score <= 0) return null;

  return (
    <>
      <MediaRating
        value={score / 2}
        max={5}
        icon={
          <StarIcon weight="fill" className="size-8 shrink-0 cursor-pointer text-primary" aria-label={t`My score`} />
        }
        onClick={() => setOpen(true)}
        className={className}
      />
      <MediaReview media={media} open={open} onOpenChange={setOpen} />
    </>
  );
}
