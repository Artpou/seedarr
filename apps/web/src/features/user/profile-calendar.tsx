import { useEffect, useMemo, useState } from "react";

import { Trans } from "@lingui/react/macro";
import { CaretDownIcon, CaretRightIcon } from "@phosphor-icons/react";
import type { ListMediaQuery } from "@seedarr/contracts";
import type { Media } from "@seedarr/sdk";
import { useInfiniteQuery } from "@tanstack/react-query";

import { flattenInfiniteResults } from "@/shared/hooks/use-infinite-list";
import { Button } from "@/shared/ui/button";
import { Separator } from "@/shared/ui/separator";

import { MediaCard } from "@/features/media/components/card/media-card";
import { MediaTable } from "@/features/media/components/media-table";
import { mediaQueries } from "@/features/media/hooks/media.queries";
import type { ViewMode } from "@/features/settings/stores/user-preference-store";

type ProfileListBase = Pick<
  ListMediaQuery,
  | "userId"
  | "with_genres"
  | "release_date_gte"
  | "release_date_lte"
  | "with_runtime_gte"
  | "with_runtime_lte"
  | "vote_average_gte"
  | "q"
  | "sortBy"
  | "sortOrder"
>;

interface MonthGroup {
  key: string;
  label: string;
  items: Media[];
}

function activityTime(media: Media): number {
  const raw = media.activityAt ?? media.userReviewAt ?? media.progress?.updatedAt;
  if (!raw) return 0;
  const time = new Date(raw).getTime();
  return Number.isNaN(time) ? 0 : time;
}

function groupByMonth(items: Media[]): MonthGroup[] {
  const map = new Map<string, MonthGroup>();

  for (const item of items) {
    const time = activityTime(item);
    const date = time > 0 ? new Date(time) : new Date();
    const key = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}`;
    const existing = map.get(key);
    if (existing) {
      existing.items.push(item);
    } else {
      map.set(key, {
        key,
        label: date.toLocaleDateString(undefined, { month: "long", year: "numeric" }),
        items: [item],
      });
    }
  }

  return [...map.values()].sort((a, b) => b.key.localeCompare(a.key));
}

function ProfileCalendarGrid({ items, viewMode }: { items: Media[]; viewMode: ViewMode }) {
  const groups = useMemo(() => groupByMonth(items), [items]);
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({});

  if (groups.length === 0) {
    return (
      <p className="text-sm text-muted-foreground py-10 text-center">
        <Trans>No watched media yet</Trans>
      </p>
    );
  }

  return (
    <div className="space-y-3">
      {groups.map((group) => {
        const isCollapsed = collapsed[group.key] ?? false;
        return (
          <section key={group.key} className="space-y-1">
            <div className="flex items-center gap-1">
              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                icon={isCollapsed ? CaretRightIcon : CaretDownIcon}
                aria-label={isCollapsed ? "Expand month" : "Collapse month"}
                onClick={() => setCollapsed((prev) => ({ ...prev, [group.key]: !isCollapsed }))}
              />
              <h2 className="text-lg sm:text-sm font-medium whitespace-nowrap capitalize">
                {group.label} ({group.items.length})
              </h2>
              <Separator className="flex-1" />
            </div>

            {!isCollapsed &&
              (viewMode === "grid" ? (
                <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-6 gap-4">
                  {group.items.map((media) => (
                    <MediaCard
                      key={`${media.type}-${media.id}`}
                      media={media}
                      showPlay
                      showPreview
                      showSocial
                      showType
                    />
                  ))}
                </div>
              ) : (
                <MediaTable media={group.items} />
              ))}
          </section>
        );
      })}
    </div>
  );
}

export function ProfileCalendar({ listBase, viewMode }: { listBase: ProfileListBase; viewMode: ViewMode }) {
  const calendarQuery = useInfiniteQuery({
    ...mediaQueries.list({ filter: "calendar", ...listBase, limit: 100 }),
  });

  useEffect(() => {
    if (calendarQuery.hasNextPage && !calendarQuery.isFetchingNextPage) {
      void calendarQuery.fetchNextPage();
    }
  }, [calendarQuery.hasNextPage, calendarQuery.isFetchingNextPage, calendarQuery.fetchNextPage]);

  const calendarItems = flattenInfiniteResults(calendarQuery);
  return <ProfileCalendarGrid items={calendarItems} viewMode={viewMode} />;
}
