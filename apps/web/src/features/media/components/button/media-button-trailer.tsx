import { useMemo, useState } from "react";

import { Trans, useLingui } from "@lingui/react/macro";
import { FilmStripIcon } from "@phosphor-icons/react";
import type { Media, Movie, TV } from "@seedarr/sdk";
import { useQuery } from "@tanstack/react-query";

import { cn } from "@/lib/utils";
import { useTmdbLocale } from "@/shared/hooks/use-tmdb-locale";
import { Button, type ButtonProps } from "@/shared/ui/button";
import { Dialog, DialogContent } from "@/shared/ui/dialog";
import { TvFocusable } from "@/shared/ui/tv/tv-focusable";

import { trailerQueries } from "@/features/media/hooks/trailer.queries";
import { useTvBackIntercept } from "@/features/tv-mode/tv-back-intercept";
import { tvTrailerFocusKey } from "@/features/tv-mode/tv-focus-keys";
import { useTvMode } from "@/features/tv-mode/tv-mode-store";

interface MediaButtonTrailerProps extends Omit<ButtonProps, "onClick"> {
  title: string;
  data?: Movie | TV;
  media?: Media;
  circular?: boolean;
}

export function MediaButtonTrailer({
  title,
  data,
  media: mediaProp,
  circular = false,
  className,
  ...props
}: MediaButtonTrailerProps) {
  const item = data ? ("movie" in data ? data.movie : data.tv) : undefined;
  const media = mediaProp ?? data?.media;
  const mediaType = media?.type === "tv" ? "tv" : "movie";
  const { i18n, t } = useLingui();
  const locale = useTmdbLocale();
  const tvMode = useTvMode();
  const [open, setOpen] = useState(false);

  useTvBackIntercept(tvMode && open, () => setOpen(false));

  const { data: fetchedTrailer } = useQuery({
    ...trailerQueries.get(media ?? ({ id: 0, type: "movie" } as Media), locale),
    enabled: Boolean(media) && !data,
  });

  const youtubeTrailer = useMemo(() => {
    if (fetchedTrailer?.key) return fetchedTrailer;
    const videos = item?.videos?.results;
    if (!videos) return null;

    return (
      videos.find((v) => v.site === "YouTube" && v.type === "Trailer" && v.iso_3166_1 === i18n.locale) ??
      videos.find((v) => v.site === "YouTube" && v.type === "Trailer") ??
      videos.find((v) => v.site === "YouTube")
    );
  }, [fetchedTrailer, item?.videos, i18n.locale]);

  if (!youtubeTrailer || !media) return null;

  const iframe = (
    <iframe
      src={`https://www.youtube.com/embed/${youtubeTrailer.key}?autoplay=1`}
      title={title}
      allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
      allowFullScreen
      className="w-full h-full rounded-lg"
    />
  );

  const label = t`Watch Trailer`;
  const openTrailer = (event: { stopPropagation: () => void }) => {
    event.stopPropagation();
    setOpen(true);
  };
  const button = circular ? (
    <button
      type="button"
      className={cn("pointer-events-auto cursor-pointer", className)}
      onClick={openTrailer}
      aria-label={label}
    >
      <span className="flex size-8 items-center justify-center rounded-full bg-primary/80 shadow-lg opacity-80 transition-all duration-300 group-hover/poster:scale-105 group-hover/poster:bg-primary group-hover/poster:opacity-100 md:size-10">
        <FilmStripIcon className="size-4 text-white md:size-5" />
      </span>
    </button>
  ) : (
    <Button variant="secondary" className={cn(className)} icon={FilmStripIcon} onClick={openTrailer} {...props}>
      <Trans>Watch Trailer</Trans>
    </Button>
  );

  return (
    <>
      {tvMode ? (
        <TvFocusable
          focusRoot
          tv={{
            focusKey: tvTrailerFocusKey(mediaType, media.id),
            onPress: () => setOpen(true),
            accessibilityLabel: label,
          }}
        >
          {button}
        </TvFocusable>
      ) : (
        button
      )}
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="sm:max-w-[90vw] max-w-[95vw] p-0 border-none aspect-video" showCloseButton={false}>
          {iframe}
        </DialogContent>
      </Dialog>
    </>
  );
}
