import { useEffect, useState } from "react";

import { Trans, useLingui } from "@lingui/react/macro";
import { ClockIcon } from "@phosphor-icons/react";
import type { Media } from "@seedarr/sdk";
import { useQuery } from "@tanstack/react-query";
import { Link, type LinkProps } from "@tanstack/react-router";

import { useTmdbLocale } from "@/shared/hooks/use-tmdb-locale";
import { Button } from "@/shared/ui/button";

import { useRole } from "@/features/auth/hooks/use-role";
import { MediaBadgeDate } from "@/features/media/components/badge/media-badge-date";
import { MediaBadgeGenre } from "@/features/media/components/badge/media-badge-genre";
import { MediaBadgeLabel } from "@/features/media/components/badge/media-badge-label";
import { MediaBadgeRating } from "@/features/media/components/badge/media-badge-rating";
import { MediaBadgeRuntime } from "@/features/media/components/badge/media-badge-runtime";
import { MediaButtonPlay } from "@/features/media/components/button/media-button-play";
import { MediaButtonRequest } from "@/features/media/components/button/media-button-request";
import { MediaButtonTorrent } from "@/features/media/components/button/media-button-torrent";
import { MediaImg } from "@/features/media/components/media-image";
import { genreDiscoverLink } from "@/features/media/helpers/genre.helper";
import { genreQueries } from "@/features/media/hooks/genre.queries";
import { useToggleWatchList } from "@/features/media/hooks/media.queries";
import { trailerQueries } from "@/features/media/hooks/trailer.queries";
import { movieQueries } from "@/features/movies/hooks/movie.queries";
import { tvQueries } from "@/features/tv/hooks/tv.queries";
import { useTvMode } from "@/features/tv-mode/tv-mode-store";

type MediaCardPreviewProps = {
  media: Media;
  detailLinkProps: LinkProps;
};

export function MediaCardPreview({ media, detailLinkProps }: MediaCardPreviewProps) {
  const { t } = useLingui();
  const locale = useTmdbLocale();
  const { role } = useRole();
  const tvMode = useTvMode();
  const toggleWatchList = useToggleWatchList();
  const [enabled, setEnabled] = useState(false);
  const mediaType = media.type === "tv" ? "tv" : "movie";

  useEffect(() => {
    setTimeout(() => {
      setEnabled(true);
    }, 1000);
  }, []);

  const { data: trailer } = useQuery({
    ...trailerQueries.get(media, locale),
    enabled,
  });

  // The IMDb score only comes with the full details.
  const movieDetails = useQuery({
    ...movieQueries.details(String(media.id), locale),
    enabled: enabled && media.type === "movie",
  });
  const tvDetails = useQuery({
    ...tvQueries.details(String(media.id), locale),
    enabled: enabled && media.type === "tv",
  });
  const imdbRating = movieDetails.data?.imdbRating ?? tvDetails.data?.imdbRating;
  const isDetailsPending = media.type === "movie" ? movieDetails.isPending : tvDetails.isPending;
  const runtime = movieDetails.data?.movie.runtime ?? media.duration ?? undefined;
  const tv = tvDetails.data?.tv;

  const { data: genreList } = useQuery(genreQueries.list(mediaType, locale));
  const detailGenres = movieDetails.data?.movie.genres ?? tvDetails.data?.tv.genres;
  const genreIdByName = new Map((genreList ?? []).map((genre) => [genre.name.toLowerCase(), genre.id]));
  const categories =
    detailGenres?.flatMap((genre) => (genre.id && genre.name ? [{ id: genre.id, name: genre.name }] : [])) ??
    (media.categories?.split(", ").filter(Boolean) ?? []).map((name) => ({
      id: genreIdByName.get(name.toLowerCase()),
      name,
    }));

  return (
    <div className="block">
      <div className="relative aspect-16/8 w-full overflow-hidden bg-muted">
        {trailer?.key ? (
          <iframe
            src={`https://www.youtube.com/embed/${trailer.key}?autoplay=1&mute=1&controls=0&modestbranding=1&rel=0&showinfo=0`}
            className="absolute inset-0 size-full pointer-events-none"
            allow="autoplay; encrypted-media"
            title={trailer.name}
          />
        ) : (
          <MediaImg media={media} type="backdrop" w="w780" className="size-full object-cover" />
        )}
      </div>

      <div className="p-3 space-y-2">
        <Link {...detailLinkProps}>
          <h2 className="font-bold">{media.title}</h2>
        </Link>

        <div className="flex items-center gap-2 text-xs flex-wrap">
          <MediaBadgeDate date={media.release_date} />
          {media.type === "tv" ? (
            tv?.number_of_seasons ? (
              <MediaBadgeLabel variant="glass">
                <Trans>
                  {tv.number_of_seasons} seasons · {tv.number_of_episodes} episodes
                </Trans>
              </MediaBadgeLabel>
            ) : null
          ) : (
            <MediaBadgeRuntime minutes={runtime} />
          )}
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          {categories.slice(0, 3).map((category) => {
            if (category.id == null) {
              return <MediaBadgeGenre key={category.name} genre={category.name} variant="secondary" />;
            }
            const link = genreDiscoverLink(mediaType, category.id, tvMode);
            return (
              <Link key={category.id} to={link.to} search={link.search} onClick={(event) => event.stopPropagation()}>
                <MediaBadgeGenre genre={category.name} variant="secondary" interactive />
              </Link>
            );
          })}
        </div>

        <div className="flex items-center gap-2 text-xs flex-wrap">
          <MediaBadgeRating
            media={media}
            tmdbRating={movieDetails.data?.movie.vote_average ?? tvDetails.data?.tv.vote_average}
            imdbRating={imdbRating}
            loading={isDetailsPending}
          />
        </div>

        <div className="flex items-center gap-2">
          {media.download ? (
            <MediaButtonPlay media={media} size="default" className="min-w-0 w-full flex-1" />
          ) : role === "viewer" ? (
            <MediaButtonRequest media={media} className="min-w-0 flex-1" />
          ) : (
            <MediaButtonTorrent media={media} className="min-w-0 flex-1" />
          )}
          <Button
            type="button"
            variant={media.inWatchList ? "default" : "secondary"}
            size="icon"
            rounded
            className="shrink-0"
            aria-label={t`Watchlist`}
            aria-pressed={media.inWatchList}
            onClick={(event) => {
              event.preventDefault();
              event.stopPropagation();
              toggleWatchList.mutate(media);
            }}
          >
            <ClockIcon weight={media.inWatchList ? "fill" : "regular"} />
          </Button>
        </div>
      </div>
    </div>
  );
}
