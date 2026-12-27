import type { ReactNode } from "react";

import { ClockIcon, HeartIcon } from "@phosphor-icons/react";
import { HoverCard, HoverCardContent, HoverCardPortal, HoverCardTrigger } from "@radix-ui/react-hover-card";
import type { Media } from "@seedarr/sdk";
import { Link, useNavigate } from "@tanstack/react-router";

import { cn } from "@/lib/utils";
import { handleSafeClick } from "@/shared/helpers/button.helper";
import { useIsMobile } from "@/shared/hooks/use-mobile";
import { Badge } from "@/shared/ui/badge";
import { Card } from "@/shared/ui/card";
import { Progress } from "@/shared/ui/progress";
import { useTvMediaFocusKey } from "@/shared/ui/tv/tv-carousel-context";
import { TvFocusable } from "@/shared/ui/tv/tv-focusable";
import { useTvCarouselEmblaScroll } from "@/shared/ui/tv/use-tv-carousel-embla-scroll";

import { DownloadProgress } from "@/features/downloads/components/download-progress";
import { isStored } from "@/features/downloads/helpers/downloads.helper";
import { MediaBadgeRating } from "@/features/media/components/badge/media-badge-rating";
import { MediaBadgeType } from "@/features/media/components/badge/media-badge-type";
import { MediaButtonPlay } from "@/features/media/components/button/media-button-play";
import { MediaImg } from "@/features/media/components/media-image";
import { useStillHoverOpen } from "@/features/media/hooks/use-still-hover-open";
import { tvArrowUpHandler } from "@/features/tv-mode/tv-arrow.helper";
import { useTvMode } from "@/features/tv-mode/tv-mode-store";
import { MediaCardMenu } from "./media-card-menu";
import { MediaCardPreview } from "./media-card-preview";

type MediaCardProps = {
  media: Media;
  className?: string;
  children?: ReactNode;
  showType?: boolean;
  showSocial?: boolean;
  showDownload?: boolean;
  showPlay?: boolean;
  showPreview?: boolean;
  showQuality?: boolean;
  /** "⋮" menu (download / change media / delete) once the download is over. Not in TV mode. */
  showMenu?: boolean;
  tvHighlighted?: boolean;
  onTvFocused?: (media: Media) => void;
  tvBarUpFocusKey?: string;
};

export function MediaCard({
  media,
  className,
  children,
  showType,
  showSocial,
  showDownload,
  showPlay,
  showPreview,
  showQuality,
  showMenu,
  tvHighlighted,
  onTvFocused,
  tvBarUpFocusKey,
}: MediaCardProps) {
  const navigate = useNavigate();
  const isMobile = useIsMobile();
  const tvMode = useTvMode();
  const tvFocusKey = useTvMediaFocusKey(media);
  const onCarouselFocused = useTvCarouselEmblaScroll();
  const previewHover = useStillHoverOpen(Boolean(showPreview) && !tvMode && !isMobile);

  const detailLinkProps =
    media.type === "tv"
      ? ({ to: "/tv/$id", params: { id: media.id.toString() } } as const)
      : ({ to: "/movies/$id", params: { id: media.id.toString() } } as const);

  const openDetail = () => navigate({ to: detailLinkProps.to, params: detailLinkProps.params });

  const showDownloadProgress =
    showDownload &&
    media.download &&
    (!media.download.torrent?.done || media.download.torrent?.transferring) &&
    !(!media.download.torrent && isStored(media.download));

  const cardBody = (
    <>
      <div className="relative aspect-2/3 w-full overflow-hidden">
        <MediaImg media={media} type="poster" className="size-full object-cover" />

        {media.download && showDownloadProgress && (
          <div className="absolute top-2 right-2">
            <DownloadProgress download={media.download} variant="circular" />
          </div>
        )}

        <div className="absolute top-2 left-2 flex items-center gap-0.5">
          {showType && <MediaBadgeType type={media.type} iconOnly />}
          {showSocial && <MediaBadgeRating media={media} onlyOne />}
          {showQuality && media.download?.quality && <Badge variant="glass">{media.download.quality}</Badge>}
        </div>

        {showSocial && media.liked && !showDownloadProgress && (
          <Badge className="absolute top-2 right-2" variant="glass">
            <HeartIcon weight="fill" className="text-primary shrink-0" />
          </Badge>
        )}

        {showSocial && media.inWatchList && !media.liked && !showDownloadProgress && (
          <Badge className="absolute top-2 right-2" variant="glass">
            <ClockIcon className="text-primary shrink-0" />
          </Badge>
        )}

        {showPlay && !isMobile && !tvMode && (
          <div className="absolute bottom-2 left-2 right-2 flex gap-1 transition-all duration-200 ease-out md:-bottom-6.5 md:group-hover:bottom-2">
            <MediaButtonPlay media={media} size="sm" className="w-full" />
          </div>
        )}
        {showPlay && isMobile && !!media.download && (
          <Progress value={media.progress?.position ?? 0} max={100} className="absolute bottom-0 left-0 h-1 w-full" />
        )}
      </div>

      {children}
    </>
  );

  const card = (
    <Card
      data-slot="media-card"
      className={cn(
        "group w-full gap-0 overflow-hidden border-2 border-transparent pt-0 pb-0 text-center transition-colors hover:border-primary",
        tvHighlighted && "border-primary bg-primary/5",
        className,
      )}
    >
      {tvMode ? (
        <div className="flex w-full flex-col">{cardBody}</div>
      ) : (
        <Link {...detailLinkProps} className="flex w-full flex-col">
          {cardBody}
        </Link>
      )}
    </Card>
  );

  const focusableCard = (
    <TvFocusable
      focusRoot
      tv={{
        focusKey: tvFocusKey,
        onPress: openDetail,
        accessibilityLabel: media.title,
        onFocused: () => {
          onCarouselFocused?.();
          onTvFocused?.(media);
        },
        ...tvArrowUpHandler(tvBarUpFocusKey),
      }}
      className="rounded-xl"
    >
      {card}
    </TvFocusable>
  );

  if (tvMode || !showPreview || isMobile) {
    return (
      <div className="relative group">
        {focusableCard}
        {showMenu && !tvMode && media.download && !showDownloadProgress && (
          <MediaCardMenu media={media} className="absolute top-2 right-2" />
        )}
      </div>
    );
  }

  return (
    <HoverCard open={previewHover.open} onOpenChange={previewHover.onOpenChange} openDelay={0} closeDelay={100}>
      <HoverCardTrigger asChild>
        <div
          className="w-full"
          onPointerEnter={previewHover.onPointerEnter}
          onPointerMove={previewHover.onPointerMove}
          onPointerLeave={previewHover.onPointerLeave}
        >
          {card}
        </div>
      </HoverCardTrigger>

      <HoverCardPortal>
        <HoverCardContent
          className="w-[380px] border-border bg-card p-0 shadow-2xl z-20 cursor-pointer"
          align="center"
          side="top"
          sideOffset={-360}
          collisionPadding={8}
          onWheel={(e) => {
            e.stopPropagation();
            window.scrollBy({ top: e.deltaY, behavior: "auto" });
          }}
          onClick={(e) =>
            handleSafeClick(e, () => navigate({ to: detailLinkProps.to, params: detailLinkProps.params }))
          }
        >
          <MediaCardPreview media={media} detailLinkProps={detailLinkProps} />
        </HoverCardContent>
      </HoverCardPortal>
    </HoverCard>
  );
}
