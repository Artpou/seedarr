import { useEffect, useState } from "react";

import type { Media } from "@seedarr/sdk";
import { useQuery } from "@tanstack/react-query";
import { Link, type LinkProps } from "@tanstack/react-router";

import { useTmdbLocale } from "@/shared/hooks/use-tmdb-locale";
import { Badge } from "@/shared/ui/badge";

import { useRole } from "@/features/auth/hooks/use-role";
import { MediaBadgeDate } from "@/features/media/components/badge/media-badge-date";
import { MediaBadgeRating } from "@/features/media/components/badge/media-badge-rating";
import { MediaButtonPlay } from "@/features/media/components/button/media-button-play";
import { MediaButtonRequest } from "@/features/media/components/button/media-button-request";
import { MediaButtonTorrent } from "@/features/media/components/button/media-button-torrent";
import { MediaImg } from "@/features/media/components/media-image";
import { MediaSocialActions } from "@/features/media/components/media-social-actions";
import { trailerQueries } from "@/features/media/hooks/trailer.queries";
import { movieQueries } from "@/features/movies/hooks/movie.queries";
import { tvQueries } from "@/features/tv/hooks/tv.queries";

type MediaCardPreviewProps = {
  media: Media;
  detailLinkProps: LinkProps;
};

export function MediaCardPreview({ media, detailLinkProps }: MediaCardPreviewProps) {
  const locale = useTmdbLocale();
  const { role } = useRole();
  const [enabled, setEnabled] = useState(false);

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

  const categories = media.categories?.split(", ").filter(Boolean) ?? [];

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
          <MediaImg media={media} type="backdrop" />
        )}
      </div>

      <div className="p-3 space-y-2">
        <MediaSocialActions media={media} size="lg" />

        <div className="flex items-center gap-8">
          <Link {...detailLinkProps}>
            <h2 className="font-bold">{media.title}</h2>
          </Link>
        </div>

        <div className="flex items-center gap-2 text-xs flex-wrap">
          <MediaBadgeRating
            media={media}
            tmdbRating={movieDetails.data?.movie.vote_average ?? tvDetails.data?.tv.vote_average}
            imdbRating={imdbRating}
            loading={isDetailsPending}
          />
          <MediaBadgeDate date={media.release_date} yearOnly />
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          {categories?.slice(0, 3).map((category) => (
            <Badge variant="secondary" key={category}>
              {category}
            </Badge>
          ))}
        </div>

        {media.overview && <p className="text-sm leading-relaxed line-clamp-4 mt-1">{media.overview}</p>}

        {media.download ? (
          <MediaButtonPlay media={media} className="w-full" />
        ) : role === "viewer" ? (
          <MediaButtonRequest media={media} className="w-full" />
        ) : (
          <MediaButtonTorrent media={media} className="w-full" />
        )}
      </div>
    </div>
  );
}
