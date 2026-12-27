import { type ReactNode, useMemo, useState } from "react";

import type { Media } from "@seedarr/sdk";
import { useQuery } from "@tanstack/react-query";
import { Link, type LinkOptions, useNavigate } from "@tanstack/react-router";

import { cn } from "@/lib/utils";
import { useIsMobile } from "@/shared/hooks/use-mobile";
import { useTmdbLocale } from "@/shared/hooks/use-tmdb-locale";
import { Card } from "@/shared/ui/card";
import { Img } from "@/shared/ui/image";
import { useTvMediaFocusKey } from "@/shared/ui/tv/tv-carousel-context";
import { TvFocusable } from "@/shared/ui/tv/tv-focusable";
import { useTvCarouselEmblaScroll } from "@/shared/ui/tv/use-tv-carousel-embla-scroll";

import { DownloadMetadata } from "@/features/downloads/components/download-metadata";
import { DownloadProgress } from "@/features/downloads/components/download-progress";
import { MediaBadgeDate } from "@/features/media/components/badge/media-badge-date";
import { MediaBadgeGenre } from "@/features/media/components/badge/media-badge-genre";
import { MediaBadgeRating } from "@/features/media/components/badge/media-badge-rating";
import { MediaButtonPlay } from "@/features/media/components/button/media-button-play";
import { MediaButtonTrailer } from "@/features/media/components/button/media-button-trailer";
import { MediaCardMenu } from "@/features/media/components/card/media-card-menu";
import { MediaImgFallback } from "@/features/media/components/media-image";
import { MediaSocialActions } from "@/features/media/components/media-social-actions";
import { genreDiscoverLink } from "@/features/media/helpers/genre.helper";
import { getBackdropUrl, getMediaDetailLinkOptions, getPosterUrl } from "@/features/media/helpers/media.helper";
import { genreQueries } from "@/features/media/hooks/genre.queries";
import { tvArrowUpHandler } from "@/features/tv-mode/tv-arrow.helper";
import { useTvMode } from "@/features/tv-mode/tv-mode-store";

function MediaCardHorizontalPoster({ media, className }: { media: Media; className?: string }) {
  const posterSrc = getPosterUrl(media.poster_path, "w185");
  const backdropSrc = getBackdropUrl(media.backdrop_path, "w780");
  const [failedPosterSrc, setFailedPosterSrc] = useState<string>();
  const posterFailed = Boolean(posterSrc) && failedPosterSrc === posterSrc;
  const src = !posterFailed && posterSrc ? posterSrc : backdropSrc;

  return (
    <Img
      src={src}
      alt={media.title}
      className={className}
      onError={() => {
        if (!posterFailed && posterSrc) setFailedPosterSrc(posterSrc);
      }}
      fallback={<MediaImgFallback media={media} compact />}
    />
  );
}

interface MediaCardHorizontalProps {
  media: Media;
  children?: ReactNode;
  /** Right-column action that stays inside the card height (search Torrents, etc.). */
  trailing?: ReactNode;
  className?: string;
  withOverview?: boolean;
  withCategories?: boolean;
  withPosterTrailer?: boolean;
  withSocialActions?: boolean;
  withDownload?: boolean;
  /** "⋮" menu (download / reset progress / change media / delete). Not in TV mode. */
  showMenu?: boolean;
  link?: LinkOptions;
  tvHighlighted?: boolean;
  onTvFocused?: (media: Media) => void;
  tvBarUpFocusKey?: string;
}

export function MediaCardHorizontal({
  media,
  children,
  trailing,
  className,
  withOverview,
  withCategories,
  withPosterTrailer,
  withSocialActions,
  withDownload,
  showMenu,
  link: linkProp,
  tvHighlighted,
  onTvFocused,
  tvBarUpFocusKey,
}: MediaCardHorizontalProps) {
  const backdropUrl = getBackdropUrl(media.backdrop_path ?? null, "w1280");
  const isMobile = useIsMobile();
  const tvMode = useTvMode();
  const locale = useTmdbLocale();
  const mediaType = media.type === "tv" ? "tv" : "movie";
  const { data: genreList } = useQuery({
    ...genreQueries.list(mediaType, locale),
    enabled: Boolean(withCategories),
  });
  const genreIdByName = new Map((genreList ?? []).map((genre) => [genre.name.toLowerCase(), genre.id]));
  const categories = withCategories
    ? (media.categories?.split(", ").filter(Boolean).slice(0, 3) ?? []).map((name) => ({
        name,
        id: genreIdByName.get(name.toLowerCase()),
      }))
    : [];
  const navigate = useNavigate();
  const tvFocusKey = useTvMediaFocusKey(media);
  const onCarouselFocused = useTvCarouselEmblaScroll();

  const link: LinkOptions = useMemo(() => {
    if (linkProp) return linkProp;
    return getMediaDetailLinkOptions(media, { tvMode });
  }, [linkProp, media, tvMode]);

  const card = (
    <Card
      className={cn(
        "relative pt-0 pb-0 mb-0 overflow-hidden rounded-lg border-2 border-transparent bg-card/60 transition-[border-color,box-shadow] hover:border-primary",
        tvHighlighted && "border-primary bg-primary/5",
        className,
        withSocialActions && isMobile && "rounded-b-none",
      )}
    >
      {!tvMode && <Link {...link} className="absolute inset-0 z-10" />}
      {showMenu && !tvMode && <MediaCardMenu media={media} className="absolute top-2 right-2 z-30" />}
      {backdropUrl && (
        <div
          className="absolute inset-0 bg-cover bg-center bg-no-repeat opacity-20"
          style={{ backgroundImage: `url(${backdropUrl})` }}
        >
          <div className="absolute inset-0 bg-linear-to-r from-background/90 via-background/70 to-background/40" />
        </div>
      )}

      <div
        className={cn(
          "relative z-20 flex items-stretch gap-3 pointer-events-none h-full",
          tvMode ? "gap-4 p-4" : "gap-3 p-3 md:p-4",
        )}
      >
        <div
          className={cn(
            "group/poster relative h-fit aspect-2/3 overflow-hidden rounded-md border border-border/40",
            tvMode ? "w-20" : "w-16 md:w-20",
          )}
        >
          <MediaCardHorizontalPoster media={media} className="size-full object-cover pointer-events-none" />
          {withPosterTrailer ? (
            media.download ? (
              <MediaButtonPlay
                media={media}
                circular
                compact
                className="absolute inset-0 z-30 flex items-center justify-center bg-black/0 opacity-0 transition-colors group-hover/poster:bg-black/50 group-hover/poster:opacity-100"
              />
            ) : (
              <MediaButtonTrailer
                title={media.title}
                media={media}
                circular
                className="absolute inset-0 z-30 flex items-center justify-center bg-black/0 opacity-0 transition-colors group-hover/poster:bg-black/50 group-hover/poster:opacity-100"
              />
            )
          ) : null}
        </div>

        <div className="flex flex-col justify-between min-w-0 flex-1 py-0.5 gap-2">
          <div className="flex justify-between gap-2">
            <div className={cn("space-y-1 flex-1", showMenu && !tvMode && "pr-8")}>
              <h3
                className={cn("font-semibold line-clamp-2 leading-snug", tvMode ? "text-lg" : "text-sm md:text-base")}
              >
                {media.title}
              </h3>
              <div className="flex flex-wrap items-center gap-2">
                {withCategories ? <MediaBadgeDate date={media.release_date} yearOnly /> : null}
                <MediaBadgeRating media={media} onlyOne={!withCategories} />
                {withCategories ? null : <MediaBadgeDate date={media.release_date} yearOnly />}
                {categories.map((category) => {
                  if (category.id == null) {
                    return <MediaBadgeGenre key={category.name} genre={category.name} variant="secondary" />;
                  }
                  const genreLink = genreDiscoverLink(mediaType, category.id, tvMode);
                  return (
                    <Link
                      key={category.id}
                      to={genreLink.to}
                      search={genreLink.search}
                      className="pointer-events-auto z-30"
                      onClick={(event) => event.stopPropagation()}
                    >
                      <MediaBadgeGenre genre={category.name} variant="secondary" interactive />
                    </Link>
                  );
                })}
              </div>
              {withOverview && (
                <p className="md:max-w-[70%] text-sm text-muted-foreground line-clamp-3 leading-snug">
                  {media.overview}
                </p>
              )}
            </div>
            {(withSocialActions && !isMobile) || trailing ? (
              <div className="flex shrink-0 flex-col items-end justify-between gap-2 self-stretch">
                {withSocialActions && !isMobile ? (
                  <MediaSocialActions media={media} size="lg" className="pointer-events-auto z-30 shrink-0" />
                ) : null}
                {trailing ? <div className="pointer-events-auto z-30">{trailing}</div> : null}
              </div>
            ) : null}
          </div>

          {children && (
            <div className={cn("z-30", tvMode ? "pointer-events-none" : "pointer-events-auto")}>{children}</div>
          )}

          {withDownload && media.download && (
            <div className="flex items-center justify-between gap-2 pointer-events-auto z-30">
              <DownloadProgress className="flex-1" download={media.download} size="sm" />
              <DownloadMetadata download={media.download} />
            </div>
          )}
        </div>
      </div>
    </Card>
  );

  const wrapped = (
    <TvFocusable
      focusRoot
      tv={{
        focusKey: tvFocusKey,
        onPress: () => navigate(link),
        accessibilityLabel: media.title,
        onFocused: () => {
          onCarouselFocused?.();
          onTvFocused?.(media);
        },
        ...tvArrowUpHandler(tvBarUpFocusKey),
      }}
      className="rounded-lg"
    >
      {card}
    </TvFocusable>
  );

  if (!isMobile || !withSocialActions) {
    return wrapped;
  }

  return (
    <div className="flex flex-col">
      {wrapped}
      <Card className="p-3 rounded-t-none">
        <MediaSocialActions media={media} size="lg" className="flex-row justify-center w-full" />
      </Card>
    </div>
  );
}
