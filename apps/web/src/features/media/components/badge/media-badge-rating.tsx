import { useLingui } from "@lingui/react/macro";
import { CheckIcon, StarIcon } from "@phosphor-icons/react";
import type { Media } from "@seedarr/sdk";

import { Badge } from "@/shared/ui/badge";
import { Separator } from "@/shared/ui/separator";
import { Spinner } from "@/shared/ui/spinner";

import { ImdbLogo, TmdbLogo } from "@/features/media/components/rating/rating-source-logo";
import { isMediaWatched } from "@/features/media/helpers/media.helper";

interface MediaBadgeRatingProps {
  media: Media;
  className?: string;
  onlyOne?: boolean;
  /** 0–10, only known once the media details are loaded. Ignored with `onlyOne`. */
  imdbRating?: number | null;
  /** 0–10, used when the media itself carries no TMDB score. */
  tmdbRating?: number | null;
  /** Details still loading: show the TMDB logo with a spinner if its score is not known yet. */
  loading?: boolean;
}

const parseScore = (score?: number | null) => (score && score > 0 ? score / 2 : null);

export function MediaBadgeRating({
  media,
  className,
  onlyOne = false,
  imdbRating,
  tmdbRating,
  loading = false,
}: MediaBadgeRatingProps) {
  const userScore = parseScore(media.userScore);
  const tmdbScore = parseScore(media.vote_average) ?? parseScore(tmdbRating);
  const imdbScore = onlyOne ? null : parseScore(imdbRating);
  const isWatched = isMediaWatched(media);

  const showTmdb = tmdbScore != null || loading;
  const showImdb = imdbScore != null;

  if (!userScore && !showTmdb && !showImdb) return null;

  if (onlyOne) {
    const activeScore = userScore ?? tmdbScore;
    if (!activeScore) return null;

    return (
      <Badge variant="glass" className={className}>
        <RatingItem score={activeScore} source={userScore != null ? "user" : "tmdb"} />
        {userScore == null && isWatched && <WatchedCheck />}
      </Badge>
    );
  }

  return (
    <Badge variant="glass" className={className}>
      {userScore && <RatingItem score={userScore} source="user" />}
      {userScore && (showTmdb || showImdb) && <Divider />}
      {showTmdb && <RatingItem score={tmdbScore} source="tmdb" />}
      {showTmdb && showImdb && <Divider />}
      {imdbScore != null && <RatingItem score={imdbScore} source="imdb" />}
      {userScore == null && isWatched && <WatchedCheck />}
    </Badge>
  );
}

function RatingItem({ score, source }: { score: number | null; source: "user" | "tmdb" | "imdb" }) {
  const { t } = useLingui();
  return (
    <div className="flex items-center gap-1">
      {source === "user" && (
        <StarIcon weight="fill" className="size-3.5 shrink-0 text-primary" aria-label={t`My rating`} />
      )}
      {source === "tmdb" && <TmdbLogo />}
      {source === "imdb" && <ImdbLogo />}
      {score == null ? (
        <Spinner className="size-3.5 text-white" />
      ) : (
        <span className="text-sm font-semibold tabular-nums leading-none tracking-tight text-white">
          {score.toFixed(1)}
        </span>
      )}
    </div>
  );
}

function Divider() {
  return <Separator orientation="vertical" className="h-3 w-px bg-white/20" />;
}

function WatchedCheck() {
  return (
    <>
      <Divider />
      <CheckIcon className="size-3.5 shrink-0 text-emerald-400" />
    </>
  );
}
