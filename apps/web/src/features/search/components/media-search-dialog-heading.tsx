import { Trans } from "@lingui/react/macro";
import { BookmarkIcon, BooksIcon, type Icon, MagnifyingGlassIcon, SparkleIcon, StarIcon } from "@phosphor-icons/react";

import { IconBadge } from "@/shared/ui/section-heading";

import type { MediaSearchDialogSectionId } from "@/features/search/helpers/media-search-dialog.helper";

const SECTION_ICONS: Record<MediaSearchDialogSectionId, Icon> = {
  library: BooksIcon,
  rated: StarIcon,
  watchlist: BookmarkIcon,
  search: MagnifyingGlassIcon,
  popular: SparkleIcon,
};

function sectionLabel(id: MediaSearchDialogSectionId) {
  switch (id) {
    case "library":
      return <Trans>In library</Trans>;
    case "rated":
      return <Trans>Rated</Trans>;
    case "watchlist":
      return <Trans>Watchlist</Trans>;
    case "search":
      return <Trans>Search</Trans>;
    case "popular":
      return <Trans>Popular</Trans>;
  }
}

export function MediaSearchDialogHeading({ id }: { id: MediaSearchDialogSectionId }) {
  return (
    <h3 className="flex min-w-0 items-center gap-1.5 text-sm font-semibold tracking-wide text-foreground">
      <IconBadge icon={SECTION_ICONS[id]} className="size-6" iconClassName="size-3.5" />
      {sectionLabel(id)}
    </h3>
  );
}
