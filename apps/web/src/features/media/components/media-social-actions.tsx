import { useState } from "react";

import { t } from "@lingui/core/macro";
import { ClockIcon, HeartIcon, InfoIcon, StarIcon } from "@phosphor-icons/react";
import type { Media } from "@seedarr/sdk";

import { cn } from "@/lib/utils";
import { Button } from "@/shared/ui/button";

import { MediaReview } from "@/features/media/components/media-review";
import { useToggleLike, useToggleWatchList } from "@/features/media/hooks/media.queries";
import { tvMediaLikeFocusKey, tvMediaReviewFocusKey, tvMediaWatchlistFocusKey } from "@/features/tv-mode/tv-focus-keys";
import { useTvMode } from "@/features/tv-mode/tv-mode-store";

interface MediaSocialActionsProps {
  media: Media;
  className?: string;
  size?: "lg" | "xl";
  /** Opens the details sheet. Hidden from `xl`, where the details column is already visible. */
  onInfo?: () => void;
}

/** Like + watchlist only. User rating lives in MediaRatingUser on detail pages. */
export function MediaSocialActions({ media, className, size = "xl", onInfo }: MediaSocialActionsProps) {
  const tvMode = useTvMode();
  const toggleLike = useToggleLike();
  const toggleWatchList = useToggleWatchList();
  const iconSize = size === "lg" ? "icon-lg" : "icon-xl";

  const [open, setOpen] = useState(false);

  const mediaType = media.type === "tv" ? "tv" : "movie";

  return (
    <div className={cn("flex flex-row gap-3", className)}>
      <Button
        size={iconSize}
        variant={media.userScore != null ? "default" : "secondary"}
        rounded
        onClick={() => setOpen(true)}
        aria-label={t`Review`}
        tv={
          tvMode
            ? {
                focusKey: tvMediaReviewFocusKey(media.id, mediaType),
                onPress: () => setOpen(true),
                accessibilityLabel: t`Review`,
              }
            : undefined
        }
      >
        <StarIcon weight={media.userScore != null ? "fill" : "regular"} />
      </Button>
      <Button
        size={iconSize}
        variant={media.liked ? "default" : "secondary"}
        rounded
        onClick={(e) => {
          e.preventDefault();
          e.stopPropagation();
          toggleLike.mutate(media);
        }}
        aria-label={t`Like`}
        tv={
          tvMode
            ? {
                focusKey: tvMediaLikeFocusKey(media.id, mediaType),
                onPress: () => toggleLike.mutate(media),
                accessibilityLabel: t`Like`,
              }
            : undefined
        }
      >
        <HeartIcon weight={media.liked ? "fill" : "regular"} />
      </Button>
      <Button
        size={iconSize}
        variant={media.inWatchList ? "default" : "secondary"}
        rounded
        onClick={(e) => {
          e.preventDefault();
          e.stopPropagation();
          toggleWatchList.mutate(media);
        }}
        aria-label={t`Watchlist`}
        tv={
          tvMode
            ? {
                focusKey: tvMediaWatchlistFocusKey(media.id, mediaType),
                onPress: () => toggleWatchList.mutate(media),
                accessibilityLabel: t`Watchlist`,
              }
            : undefined
        }
      >
        <ClockIcon className={cn(media.inWatchList && "text-white")} />
      </Button>
      {onInfo && !tvMode && (
        <Button size={iconSize} variant="secondary" rounded className="xl:hidden" onClick={onInfo} aria-label={t`Info`}>
          <InfoIcon />
        </Button>
      )}
      <MediaReview media={media} open={open} onOpenChange={setOpen} />
    </div>
  );
}
