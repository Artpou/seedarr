import { useEffect, useRef } from "react";

import { Trans, useLingui } from "@lingui/react/macro";
import { Link, useLocation } from "@tanstack/react-router";

import { useIsMobile } from "@/shared/hooks/use-mobile";
import { Button } from "@/shared/ui/button";
import { Dialog, DialogContent, DialogTitle } from "@/shared/ui/dialog";
import { Input } from "@/shared/ui/input";

import { useAuth } from "@/features/auth/auth-store";
import { useRole } from "@/features/auth/hooks/use-role";
import { MediaButtonTorrent } from "@/features/media/components/button/media-button-torrent";
import { MediaCardHorizontal } from "@/features/media/components/card/media-card-horizontal";
import { MediaSearchDialogHeading } from "@/features/search/components/media-search-dialog-heading";
import {
  type MediaSearchDialogSection,
  mediaSearchDialogSeeMore,
} from "@/features/search/helpers/media-search-dialog.helper";
import { useMediaSearchDialog } from "@/features/search/hooks/use-media-search-dialog";
import { MediaSearchDialogSkeleton } from "@/features/search/media-search-dialog-skeleton";

interface MediaSearchDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

function MediaSearchDialogSectionBlock({
  section,
  query,
  userId,
  isMobile,
}: {
  section: MediaSearchDialogSection;
  query: string;
  userId?: string;
  isMobile: boolean;
}) {
  const seeMore = mediaSearchDialogSeeMore(section.id, query, userId);
  const { isViewer } = useRole();

  return (
    <section className="space-y-2">
      <div className="flex items-center justify-between gap-2 px-1">
        <MediaSearchDialogHeading id={section.id} />
        {seeMore ? (
          <Button variant="secondary" size={!isMobile ? "sm" : "default"} asChild>
            <Link {...seeMore}>
              <Trans>See more</Trans>
            </Link>
          </Button>
        ) : null}
      </div>
      <div className="space-y-2">
        {section.items.map((media) => (
          <MediaCardHorizontal
            key={`${media.type}-${media.id}`}
            media={media}
            withOverview={Boolean(media.overview?.trim())}
            withCategories
            withSocialActions
            withPosterTrailer
            trailing={
              !isViewer && section.id !== "library" ? <MediaButtonTorrent media={media} size="sm" /> : undefined
            }
          />
        ))}
      </div>
    </section>
  );
}

export function MediaSearchDialog({ open, onOpenChange }: MediaSearchDialogProps) {
  const { t } = useLingui();
  const isMobile = useIsMobile();
  const location = useLocation();
  const userId = useAuth((state) => state.user?.id);
  const { query, setQuery, liveQuery, browsing, sections, showSkeletons, showEmpty, showBrowseEmpty } =
    useMediaSearchDialog(open);

  useEffect(() => {
    if (!open) return;
    const frame = requestAnimationFrame(() => document.getElementById("media-search-dialog-input")?.focus());
    return () => cancelAnimationFrame(frame);
  }, [open]);

  const locationKeyRef = useRef(location.href);
  useEffect(() => {
    if (locationKeyRef.current === location.href) return;
    locationKeyRef.current = location.href;
    onOpenChange(false);
  }, [location.href, onOpenChange]);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="flex max-h-[min(90dvh,800px)] w-full max-w-2xl flex-col gap-0 overflow-hidden p-0 sm:max-w-2xl">
        <DialogTitle className="sr-only">
          <Trans>Search</Trans>
        </DialogTitle>
        <div className="flex items-center gap-2 border-b border-border px-3 py-3">
          <Input
            id="media-search-dialog-input"
            type="search"
            search
            h="lg"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder={t`Search movies, TV shows...`}
            aria-label={t`Search`}
            classNameWrapper="min-w-0 flex-1"
            className="h-12 rounded-full"
          />
          {isMobile ? (
            <Button type="button" variant="ghost" className="shrink-0" onClick={() => onOpenChange(false)}>
              <Trans>Cancel</Trans>
            </Button>
          ) : null}
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto px-3 py-3">
          {showSkeletons ? (
            <MediaSearchDialogSkeleton isMobile={isMobile} catalogId={browsing ? "popular" : "search"} />
          ) : null}

          {showEmpty ? (
            <p className="px-1 py-6 text-center text-sm text-muted-foreground">
              <Trans>No results found for "{liveQuery}"</Trans>
            </p>
          ) : null}

          {showBrowseEmpty ? (
            <p className="px-1 py-6 text-center text-sm text-muted-foreground">
              <Trans>Search your library, ratings, watchlist, or the catalog.</Trans>
            </p>
          ) : null}

          {!showSkeletons && sections.length > 0 ? (
            <div className="space-y-4">
              {sections.map((section) => (
                <MediaSearchDialogSectionBlock
                  key={section.id}
                  section={section}
                  query={liveQuery}
                  userId={userId}
                  isMobile={isMobile}
                />
              ))}
            </div>
          ) : null}
        </div>
      </DialogContent>
    </Dialog>
  );
}
