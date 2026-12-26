import { useMemo, useState } from "react";

import { Trans } from "@lingui/react/macro";
import { InfoIcon } from "@phosphor-icons/react";
import type { Movie, TV } from "@seedarr/sdk";

import { Button } from "@/shared/ui/button";
import { Label } from "@/shared/ui/label";
import { Sheet, SheetContent, SheetHeader, SheetTitle } from "@/shared/ui/sheet";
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
import { tvMediaGenreFocusKey } from "@/features/tv-mode/tv-focus-keys";
import { useTvMode } from "@/features/tv-mode/tv-mode-store";

interface MediaSheetInfoProps {
  data: Movie | TV;
  /** Shown at the end of the title row, below `xl`. */
  actions?: React.ReactNode;
  children?: React.ReactNode;
}

function isMovie(data: Movie | TV): data is Movie {
  return "movie" in data;
}

export function MediaSheetInfo({ data, actions, children }: MediaSheetInfoProps) {
  const tvMode = useTvMode();
  const [sheetOpen, setSheetOpen] = useState(false);
  const media = data.media;
  const movie = isMovie(data) ? data.movie : null;
  const tv = !isMovie(data) ? data.tv : null;

  const title = movie?.title || movie?.original_title || tv?.name || tv?.original_name || "";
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
          <h1>{title}</h1>
          {!tvMode && (
            <Button
              type="button"
              variant="ghost"
              icon={InfoIcon}
              onClick={() => setSheetOpen(true)}
              className="px-0 xl:hidden self-center"
            />
          )}
          {actions && <div className="ml-auto shrink-0 self-center xl:hidden">{actions}</div>}
        </div>
        <div className="flex flex-wrap items-center gap-2.5">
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
                  <MediaBadgeGenre
                    genre={genre}
                    size="lg"
                    variant="secondary"
                    className="cursor-pointer hover:bg-secondary/80"
                  />
                </TvRouterLink>
              );
            })}
          </div>
        )}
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

      <div className="flex flex-col gap-5 pt-1">
        <div className="flex items-center gap-6 flex-wrap">
          {media && <MediaRatingUser media={media} />}
          <MediaRatingTmdb score={tmdbScore} tmdbId={tmdbId} type={type} />
          <MediaRatingImdb rating={data.imdbRating} imdbId={imdbId} />
          <MediaLinkLetterboxd tmdbId={tmdbId} />
        </div>
        <MediaProviders watchProviders={watchProviders} mediaName={title} />
      </div>

      <Sheet open={sheetOpen} onOpenChange={setSheetOpen}>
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
