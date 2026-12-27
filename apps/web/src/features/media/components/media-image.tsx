import { FilmStripIcon, TelevisionIcon } from "@phosphor-icons/react";
import type { Media } from "@seedarr/sdk";

import { cn } from "@/lib/utils";
import { Img, type ImgProps } from "@/shared/ui/image";

import {
  type BackdropFormat,
  getBackdropUrl,
  getPosterUrl,
  type PosterFormat,
} from "@/features/media/helpers/media.helper";

interface MediaImgBaseProps extends Omit<ImgProps, "fallback" | "src"> {
  media: Media;
}

interface MediaImgPosterProps extends MediaImgBaseProps {
  type?: "poster";
  w?: PosterFormat;
}

interface MediaImgBackdropProps extends MediaImgBaseProps {
  type: "backdrop";
  w?: BackdropFormat;
}

type MediaImgProps = MediaImgBackdropProps | MediaImgPosterProps;

export function MediaImgFallback({ media, compact }: { media: Media; compact?: boolean }) {
  return (
    <div
      className={cn(
        "relative flex size-full aspect-2/3 flex-col items-center justify-center overflow-hidden bg-card text-center select-none",
        compact ? "gap-1 p-1" : "gap-3 p-4",
      )}
    >
      <div className="absolute inset-0 bg-linear-to-bl from-primary/20 via-transparent to-card/30 pointer-events-none" />

      <div className={cn("relative z-10 flex flex-col items-center", compact ? "gap-1" : "gap-3")}>
        <div
          className={cn(
            "border border-border bg-muted/40 shadow-inner",
            compact ? "rounded-md p-1.5" : "rounded-xl p-3",
          )}
        >
          {media.type === "movie" ? (
            <FilmStripIcon className={cn("text-card-foreground", compact ? "size-4" : "size-8")} />
          ) : (
            <TelevisionIcon className={cn("text-card-foreground", compact ? "size-4" : "size-8")} />
          )}
        </div>

        <span className={cn("font-medium line-clamp-3 text-card-foreground", compact ? "text-[9px]" : "text-sm")}>
          {media.title}
        </span>
      </div>
    </div>
  );
}

export function MediaImg({ media, type, w, ...props }: MediaImgProps) {
  const src = type === "backdrop" ? getBackdropUrl(media.backdrop_path, w) : getPosterUrl(media.poster_path, w);

  return <Img src={src} fallback={<MediaImgFallback media={media} />} {...props} />;
}
