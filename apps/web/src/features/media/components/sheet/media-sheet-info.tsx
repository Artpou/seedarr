import { useMemo } from "react";

import { Trans } from "@lingui/react/macro";
import type { Movie, TV } from "@seedarr/sdk";

import { Flag } from "@/shared/components/flag";
import { Label } from "@/shared/ui/label";
import { Sheet, SheetContent, SheetHeader, SheetTitle } from "@/shared/ui/sheet";
import { TooltipWrapper } from "@/shared/ui/tooltip-wrapper";
import { TvRouterLink } from "@/shared/ui/tv/tv-router-link";

import { MediaBadgeDate } from "@/features/media/components/badge/media-badge-date";
import { MediaBadgeGenre } from "@/features/media/components/badge/media-badge-genre";
import { MediaBadgeLabel } from "@/features/media/components/badge/media-badge-label";
import { MediaBadgeRuntime } from "@/features/media/components/badge/media-badge-runtime";
import { MediaDetails } from "@/features/media/components/media-details";
import { MediaProviders } from "@/features/media/components/media-providers";
import {
  MediaLinkLetterboxd,
  MediaRatingImdb,
  MediaRatingTmdb,
  MediaRatingUser,
} from "@/features/media/components/rating/media-rating";
import { genreDiscoverLink } from "@/features/media/helpers/genre.helper";
import { mediaOriginCountry } from "@/features/media/helpers/media.helper";
import { tvMediaGenreFocusKey } from "@/features/tv-mode/tv-focus-keys";
import { useTvMode } from "@/features/tv-mode/tv-mode-store";

interface MediaSheetInfoProps {
  data: Movie | TV;
  /** Shown at the end of the title row, below `xl`. */
  actions?: React.ReactNode;
  children?: React.ReactNode;
  detailsOpen: boolean;
  onDetailsOpenChange: (open: boolean) => void;
}

function isMovie(data: Movie | TV): data is Movie {
  return "movie" in data;
}

export function MediaSheetInfo({ data, actions, children, detailsOpen, onDetailsOpenChange }: MediaSheetInfoProps) {
  const tvMode = useTvMode();
  const media = data.media;
  const movie = isMovie(data) ? data.movie : null;
  const tv = !isMovie(data) ? data.tv : null;

  const title = movie?.title || movie?.original_title || tv?.name || tv?.original_name || "";
  const originalTitle = (movie?.original_title || tv?.original_name)?.trim() || undefined;
  const originCountry = mediaOriginCountry({
    originCountry: tv?.origin_country,
    productionCountries: movie?.production_countries || tv?.production_countries,
  });
  const overview = movie?.overview || tv?.overview;
  const tagline = movie?.tagline || tv?.tagline;
  const genres = movie?.genres || tv?.genres || [];
  const imdbId = media?.imdbId || movie?.external_ids?.imdb_id || tv?.external_ids?.imdb_id;
  const tmdbScore = media?.vote_average ?? movie?.vote_average ?? tv?.vote_average;
  const tmdbId = movie?.id ?? tv?.id ?? 0;
  const type = movie ? "movie" : "tv";
  const watchProviders = movie?.["watch/providers"] || tv?.["watch/providers"];
  const releaseDate = movie?.release_date || tv?.first_air_date;
  const runtime = movie?.runtime ?? tv?.episode_run_time?.[0];

  const episodeBadge = useMemo(() => {
    if (!tv || !(tv.number_of_seasons ?? 0)) return null;
    return (
      <Trans>
        {tv.number_of_seasons} seasons · {tv.number_of_episodes} episodes
      </Trans>
    );
  }, [tv]);

  const nextEpisode = tv?.next_episode_to_air;

  return (
    <div className="flex flex-col gap-5">
      <div className="space-y-2">
        <div className="flex gap-2">
          <TooltipWrapper
            side="top"
            tooltip={originalTitle ? <Trans>Original title: {originalTitle}</Trans> : undefined}
          >
            <h1 tabIndex={originalTitle ? 0 : undefined} className={originalTitle ? "cursor-help" : undefined}>
              {title}
            </h1>
          </TooltipWrapper>
          {actions && <div className="ml-auto shrink-0 self-center xl:hidden">{actions}</div>}
        </div>
        <div className="flex flex-wrap items-center gap-2.5">
          {originCountry ? <Flag country={originCountry} className="size-5 shrink-0" /> : null}
          <MediaBadgeDate date={releaseDate} size="lg" variant="glass" />
          <MediaBadgeRuntime minutes={runtime} size="lg" variant="glass" />
          <MediaBadgeLabel variant="glass" show={!!episodeBadge} size="lg">
            {episodeBadge}
          </MediaBadgeLabel>
          <MediaBadgeLabel show={!!nextEpisode?.air_date} variant="glass" size="lg">
            {nextEpisode?.air_date ? (
              <Trans>
                Next episode: S{nextEpisode.season_number}E{nextEpisode.episode_number} -{" "}
                {new Date(nextEpisode.air_date).toLocaleDateString()}
              </Trans>
            ) : null}
          </MediaBadgeLabel>
        </div>
        {genres.length > 0 && (
          <div className="flex flex-wrap items-center gap-2">
            {genres.slice(0, 4).map((genre) => {
              const genreId = typeof genre === "string" ? undefined : genre.id;
              if (genreId == null) {
                return (
                  <MediaBadgeGenre
                    key={typeof genre === "string" ? genre : genre.name}
                    genre={genre}
                    size="lg"
                    variant="secondary"
                  />
                );
              }

              const link = genreDiscoverLink(type, genreId, tvMode);
              return (
                <TvRouterLink
                  key={genreId}
                  tvFocusKey={tvMediaGenreFocusKey(type, tmdbId, genreId)}
                  to={link.to}
                  search={link.search}
                  accessibilityLabel={typeof genre === "string" ? genre : (genre.name ?? undefined)}
                >
                  <MediaBadgeGenre genre={genre} size="lg" variant="secondary" interactive />
                </TvRouterLink>
              );
            })}
          </div>
        )}
      </div>

      <div className="flex items-center gap-6 flex-wrap">
        {media && <MediaRatingUser media={media} />}
        <MediaRatingTmdb score={tmdbScore} tmdbId={tmdbId} type={type} />
        <MediaRatingImdb rating={data.imdbRating} imdbId={imdbId} />
        {type === "movie" && <MediaLinkLetterboxd tmdbId={tmdbId} />}
      </div>

      {children}

      {(tagline || overview) && (
        <div className="space-y-1">
          {tagline && (
            <Label variant="secondary" size="lg">
              {tagline}
            </Label>
          )}
          {overview && <p>{overview}</p>}
        </div>
      )}

      <MediaProviders watchProviders={watchProviders} mediaName={title} />

      <Sheet open={detailsOpen} onOpenChange={onDetailsOpenChange}>
        <SheetContent side="right" className="w-[350px] sm:w-[400px]">
          <SheetHeader>
            <SheetTitle>{title}</SheetTitle>
          </SheetHeader>
          <div className="mx-4">
            <MediaDetails data={data} />
          </div>
        </SheetContent>
      </Sheet>
    </div>
  );
}
