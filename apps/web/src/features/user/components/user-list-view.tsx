import { useState } from "react";

import { Trans, useLingui } from "@lingui/react/macro";
import { CalendarIcon, SquaresFourIcon } from "@phosphor-icons/react";
import { useNavigate } from "@tanstack/react-router";

import { ResponsiveTabs } from "@/shared/components/responsive-tabs";
import { flattenInfiniteResults } from "@/shared/hooks/use-infinite-list";
import { useIsMobile } from "@/shared/hooks/use-mobile";
import { Container } from "@/shared/ui/container";
import { SectionHeading } from "@/shared/ui/section-heading";

import { useAuth } from "@/features/auth/auth-store";
import { MediaGrid } from "@/features/media/components/media-grid";
import { LibraryFiltersSheet } from "@/features/media/components/sheet/media-sheet-filter-library";
import { useMediaList } from "@/features/media/hooks/use-media";
import { ProfilePageNav } from "@/features/user/components/profile-page-nav";
import { ProfileCalendar } from "@/features/user/profile-calendar";
import type { ProfileSection } from "@/features/user/profile-sections";
import { type ProfileRouteSearch, pickProfileLibraryFilters } from "@/routes/helpers/profile-route.helper";

export interface UserListViewProps {
  userId: string;
  section: ProfileSection;
  search: ProfileRouteSearch;
}

/** "See more" page of a profile carousel: filterable grid (plus a calendar for the watch history). */
export function UserListView({ userId, section, search }: UserListViewProps) {
  const { t } = useLingui();
  const navigate = useNavigate();
  const currentUser = useAuth((s) => s.user);
  const isMobile = useIsMobile();
  const [display, setDisplay] = useState<"grid" | "calendar">("grid");
  const libraryFilters = pickProfileLibraryFilters(search);
  const listBase = { userId, q: search.q?.trim() || undefined, ...libraryFilters };

  const query = useMediaList({ ...section.query, ...listBase });

  return (
    <Container>
      <div className="space-y-6">
        {isMobile && currentUser?.id === userId && <ProfilePageNav userId={userId} />}

        <div className="flex flex-wrap items-center justify-between gap-3">
          <h1 className="text-2xl font-bold">
            <SectionHeading icon={section.icon}>{t(section.title)}</SectionHeading>
          </h1>
          <div className="flex items-center gap-2">
            {section.id === "history" && (
              <ResponsiveTabs
                value={display}
                onValueChange={(value) => setDisplay(value === "calendar" ? "calendar" : "grid")}
                options={[
                  { value: "grid", label: <Trans>Grid</Trans>, icon: SquaresFourIcon },
                  { value: "calendar", label: <Trans>Calendar</Trans>, icon: CalendarIcon },
                ]}
              />
            )}
            <LibraryFiltersSheet
              genreScope="both"
              type="movie"
              value={libraryFilters}
              onChange={(value) => void navigate({ to: ".", search: { ...search, ...value }, resetScroll: false })}
            />
          </div>
        </div>

        {display === "calendar" ? (
          <ProfileCalendar listBase={listBase} viewMode="grid" />
        ) : !query.isPending && flattenInfiniteResults(query).length === 0 ? (
          <div className="flex items-center justify-center py-20 text-muted-foreground">
            <p className="text-lg">
              <Trans>No items yet.</Trans>
            </p>
          </div>
        ) : (
          <MediaGrid query={query} showType />
        )}
      </div>
    </Container>
  );
}
