import { useLingui } from "@lingui/react/macro";
import type { Media } from "@seedarr/sdk";
import { CheckIcon, StarIcon } from "lucide-react";

import { Badge } from "@/shared/ui/badge";
import { Separator } from "@/shared/ui/separator";

import { ImdbLogo, TmdbLogo } from "@/features/media/components/rating/rating-source-logo";
import { isMediaWatched } from "@/features/media/helpers/media.helper";

interface MediaBadgeRatingProps {
  media: Media;
  className?: string;
  onlyOne?: boolean;
  /** 0–10, only known once the media details are loaded. Ignored with `onlyOne`. */
  imdbRating?: number | null;
}

const parseScore = (score?: number | null) => (score && score > 0 ? score / 2 : null);

export function MediaBadgeRating({ media, className, onlyOne = false, imdbRating }: MediaBadgeRatingProps) {
  const userScore = parseScore(media.userScore);
  const tmdbScore = parseScore(media.vote_average);
  const imdbScore = onlyOne ? null : parseScore(imdbRating);
  const isWatched = isMediaWatched(media);

  if (!userScore && !tmdbScore && !imdbScore) return null;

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
      {userScore && (tmdbScore || imdbScore) && <Divider />}
      {tmdbScore && <RatingItem score={tmdbScore} source="tmdb" />}
      {tmdbScore && imdbScore && <Divider />}
      {imdbScore && <RatingItem score={imdbScore} source="imdb" />}
      {userScore == null && isWatched && <WatchedCheck />}
    </Badge>
  );
}

function RatingItem({ score, source }: { score: number; source: "user" | "tmdb" | "imdb" }) {
  const { t } = useLingui();
  return (
    <div className="flex items-center gap-1">
      {source === "user" && (
        <StarIcon className="size-3.5 shrink-0 fill-current text-primary" aria-label={t`My rating`} />
      )}
      {source === "tmdb" && <TmdbLogo />}
      {source === "imdb" && <ImdbLogo />}
      <span className="text-sm font-semibold tabular-nums leading-none tracking-tight text-white">
        {score.toFixed(1)}
      </span>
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
