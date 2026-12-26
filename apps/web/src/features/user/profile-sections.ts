import { msg } from "@lingui/core/macro";
import { BookmarkIcon, ClockCounterClockwiseIcon, type Icon, StarIcon, TrophyIcon } from "@phosphor-icons/react";
import type { ListMediaQuery } from "@seedarr/contracts";

export type ProfileSection = {
  id: "reviewed" | "top-rated" | "watch-list" | "history";
  to: "/user/$id/reviewed" | "/user/$id/top-rated" | "/user/$id/watch-list" | "/user/$id/history";
  title: ReturnType<typeof msg>;
  icon: Icon;
  query: Pick<ListMediaQuery, "filter" | "sortBy" | "sortOrder">;
  /** Shows under each card the date the media was rated. */
  showRatedAt?: boolean;
};

/** One carousel on the profile and its "See more" page, in display order. */
export const PROFILE_SECTIONS = {
  recentlyReviewed: {
    id: "reviewed",
    to: "/user/$id/reviewed",
    title: msg`Recently reviewed`,
    icon: StarIcon,
    query: { filter: "rated" },
    showRatedAt: true,
  },
  topRated: {
    id: "top-rated",
    to: "/user/$id/top-rated",
    title: msg`Top rated`,
    icon: TrophyIcon,
    query: { filter: "rated", sortBy: "score", sortOrder: "desc" },
    showRatedAt: true,
  },
  watchList: {
    id: "watch-list",
    to: "/user/$id/watch-list",
    title: msg`Watchlist`,
    icon: BookmarkIcon,
    query: { filter: "watch-list" },
  },
  history: {
    id: "history",
    to: "/user/$id/history",
    title: msg`History`,
    icon: ClockCounterClockwiseIcon,
    query: { filter: "history" },
  },
} satisfies Record<string, ProfileSection>;

export const PROFILE_CAROUSEL_LIMIT = 20;
