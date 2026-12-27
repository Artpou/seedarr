import { Skeleton } from "@/shared/ui/skeleton";

import { MediaSearchDialogHeading } from "@/features/search/components/media-search-dialog-heading";
import type { MediaSearchDialogSectionId } from "@/features/search/helpers/media-search-dialog.helper";

function MediaSearchDialogCardSkeleton({ isMobile, showTorrent }: { isMobile: boolean; showTorrent: boolean }) {
  return (
    <div className="overflow-hidden rounded-lg bg-card/60 p-3 md:p-4">
      <div className="flex items-stretch gap-3">
        <Skeleton className="aspect-2/3 w-16 shrink-0 rounded-md md:w-20" />
        <div className="flex min-w-0 flex-1 justify-between gap-2">
          <div className="flex min-w-0 flex-1 flex-col gap-2 py-0.5">
            <Skeleton className="h-5 w-1/2 max-w-xs rounded-md" />
            <div className="flex items-center gap-2">
              <Skeleton className="h-5 w-10 rounded-md" />
              <Skeleton className="h-5 w-12 rounded-md" />
              <Skeleton className="h-5 w-14 rounded-md" />
              <Skeleton className="h-5 w-16 rounded-md" />
            </div>
            <Skeleton className="h-3 w-[70%] rounded-md" />
            <Skeleton className="h-3 w-[55%] rounded-md" />
          </div>
          <div className="flex shrink-0 flex-col items-end justify-between gap-2 self-stretch">
            {!isMobile ? (
              <div className="flex gap-3">
                <Skeleton className="size-10 rounded-full" />
                <Skeleton className="size-10 rounded-full" />
                <Skeleton className="size-10 rounded-full" />
              </div>
            ) : null}
            {showTorrent ? <Skeleton className="h-8 w-24 rounded-md" /> : null}
          </div>
        </div>
      </div>
    </div>
  );
}

export function MediaSearchDialogSkeleton({
  isMobile,
  catalogId,
}: {
  isMobile: boolean;
  catalogId: "search" | "popular";
}) {
  const sections: MediaSearchDialogSectionId[] = ["library", "rated", "watchlist", catalogId];

  return (
    <div className="space-y-4">
      {sections.map((id) => (
        <section key={id} className="space-y-2">
          <div className="flex items-center justify-between gap-2 px-1">
            <MediaSearchDialogHeading id={id} />
            <Skeleton className="h-8 w-20 rounded-md" />
          </div>
          <div className="space-y-2">
            <MediaSearchDialogCardSkeleton isMobile={isMobile} showTorrent={id !== "library"} />
            <MediaSearchDialogCardSkeleton isMobile={isMobile} showTorrent={id !== "library"} />
          </div>
        </section>
      ))}
    </div>
  );
}
