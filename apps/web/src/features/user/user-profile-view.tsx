import { useMemo } from "react";

import { Trans, useLingui } from "@lingui/react/macro";
import type { Media } from "@seedarr/sdk";
import { useInfiniteQuery, useQuery, useSuspenseQuery } from "@tanstack/react-query";

import { BadgeRole } from "@/shared/components/badge/badge-role";
import { StatSurfaceGlow } from "@/shared/components/stats/stat-surface";
import { flattenInfiniteResults } from "@/shared/hooks/use-infinite-list";
import { useIsMobile } from "@/shared/hooks/use-mobile";
import { Container } from "@/shared/ui/container";

import { useAuth } from "@/features/auth/auth-store";
import { MediaCarousel } from "@/features/media/components/carousel/media-carousel";
import { mediaQueries } from "@/features/media/hooks/media.queries";
import { RequestCarousel } from "@/features/request/components/request-carousel";
import { requestQueries } from "@/features/request/hooks/request.queries";
import { ProfilePageNav } from "@/features/user/components/profile-page-nav";
import { UserAvatar } from "@/features/user/components/user-avatar";
import { UserProfileStats } from "@/features/user/components/user-profile-stats";
import { userQueries } from "@/features/user/hooks/user.queries";
import { PROFILE_CAROUSEL_LIMIT, PROFILE_SECTIONS, type ProfileSection } from "@/features/user/profile-sections";
import type { ProfileRouteSearch } from "@/routes/helpers/profile-route.helper";

export interface UserProfileViewProps {
  userId: string;
  search: ProfileRouteSearch;
}

export function UserProfileView({ userId: id, search }: UserProfileViewProps) {
  const currentUser = useAuth((s) => s.user);
  const isOwnProfile = currentUser?.id === id;
  const isMobile = useIsMobile();
  const mobileOwnProfile = isMobile && isOwnProfile;
  const q = search.q?.trim() || undefined;

  const { data: profileUser } = useSuspenseQuery(userQueries.details(id));
  const { data: requestsData = [] } = useQuery({ ...requestQueries.mine(), enabled: isOwnProfile });
  const pendingRequests = useMemo(
    () =>
      requestsData.filter((r) => {
        const status = (r as { status?: string }).status;
        return !status || status === "pending";
      }),
    [requestsData],
  );

  const recentlyReviewed = useSectionMedia(PROFILE_SECTIONS.recentlyReviewed, id, q);
  const topRated = useSectionMedia(PROFILE_SECTIONS.topRated, id, q);
  const watchList = useSectionMedia(PROFILE_SECTIONS.watchList, id, q);
  const history = useSectionMedia(PROFILE_SECTIONS.history, id, q);

  const sections = [recentlyReviewed, topRated, watchList, history];
  const isEmpty = sections.every((section) => !section.isPending && section.items.length === 0);
  const displayName = profileUser.pseudo || profileUser.username;

  return (
    <Container className="space-y-8">
      {!mobileOwnProfile && (
        <StatSurfaceGlow className="p-6 sm:p-8">
          <div className="flex flex-col gap-8 lg:flex-row lg:items-stretch lg:gap-10 xl:gap-14">
            <div className="flex shrink-0 flex-col items-center gap-5 sm:flex-row sm:items-center sm:gap-6 lg:max-w-[min(100%,28rem)]">
              <div className="relative shrink-0">
                <div className="absolute -inset-2 rounded-full bg-primary/25 blur-xl opacity-60" aria-hidden />
                <div className="relative rounded-full ring-2 ring-background/80 ring-offset-2 ring-offset-background/50">
                  <UserAvatar user={profileUser} editable />
                </div>
              </div>

              <div className="flex max-w-md flex-col items-center gap-1 text-center sm:items-start sm:text-left">
                <h2 className="truncate text-2xl font-semibold tracking-tight sm:text-3xl">{displayName}</h2>
                <div className="mt-2 flex flex-wrap items-center justify-center gap-2 sm:justify-start">
                  <BadgeRole role={profileUser.role} />
                </div>
              </div>
            </div>

            <UserProfileStats userId={id} className="lg:min-w-[min(100%,24rem)]" />
          </div>
        </StatSurfaceGlow>
      )}

      {mobileOwnProfile && (
        <div className="space-y-2">
          <ProfilePageNav userId={id} />
          <UserProfileStats userId={id} />
        </div>
      )}

      {isOwnProfile && pendingRequests.length > 0 && (
        <RequestCarousel
          requests={pendingRequests}
          seeMoreTo={`/user/${id}/requests`}
          seeMoreSearch={{ status: "pending" }}
        />
      )}

      {(
        [
          [PROFILE_SECTIONS.recentlyReviewed, recentlyReviewed],
          [PROFILE_SECTIONS.topRated, topRated],
          [PROFILE_SECTIONS.watchList, watchList],
          [PROFILE_SECTIONS.history, history],
        ] as const
      ).map(([section, { items }]: readonly [ProfileSection, { items: Media[] }]) => (
        <MediaCarousel
          key={section.id}
          title={<SectionTitle section={section} />}
          titleIcon={section.icon}
          data={items}
          seeMoreTo={`/user/${id}/${section.id}`}
          showType
          renderCaption={section.showRatedAt ? (media) => <RatedAt media={media} /> : undefined}
        />
      ))}

      {isEmpty && (
        <p className="py-10 text-center text-sm text-muted-foreground">
          <Trans>Nothing here yet</Trans>
        </p>
      )}
    </Container>
  );
}

function RatedAt({ media }: { media: Media }) {
  const { i18n } = useLingui();
  if (!media.userReviewAt) return null;

  return (
    <p className="mt-1.5 text-center text-xs text-muted-foreground">
      {new Date(media.userReviewAt).toLocaleDateString(i18n.locale, { dateStyle: "medium" })}
    </p>
  );
}

function useSectionMedia(section: ProfileSection, userId: string, q: string | undefined) {
  const query = useInfiniteQuery(mediaQueries.list({ ...section.query, userId, q, limit: PROFILE_CAROUSEL_LIMIT }));
  return { items: flattenInfiniteResults(query), isPending: query.isPending };
}

function SectionTitle({ section }: { section: ProfileSection }) {
  const { t } = useLingui();
  return t(section.title);
}
