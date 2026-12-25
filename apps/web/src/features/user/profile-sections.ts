import { msg } from "@lingui/core/macro";
import { BookmarkIcon, HeartIcon, type Icon, StarIcon, TrophyIcon } from "@phosphor-icons/react";
import type { ListMediaQuery } from "@seedarr/contracts";

export type ProfileSection = {
  id: "history" | "top-rated" | "watch-list" | "likes";
  to: "/user/$id/history" | "/user/$id/top-rated" | "/user/$id/watch-list" | "/user/$id/likes";
  title: ReturnType<typeof msg>;
  icon: Icon;
  query: Pick<ListMediaQuery, "filter" | "sortBy" | "sortOrder">;
};

/** One carousel on the profile and its "See more" page, in display order. */
export const PROFILE_SECTIONS = {
  recentlyReviewed: {
    id: "history",
    to: "/user/$id/history",
    title: msg`Recently reviewed`,
    icon: StarIcon,
    query: { filter: "rated" },
  },
  topRated: {
    id: "top-rated",
    to: "/user/$id/top-rated",
    title: msg`Top rated`,
    icon: TrophyIcon,
    query: { filter: "rated", sortBy: "score", sortOrder: "desc" },
  },
  watchList: {
    id: "watch-list",
    to: "/user/$id/watch-list",
    title: msg`Watchlist`,
    icon: BookmarkIcon,
    query: { filter: "watch-list" },
  },
  likes: { id: "likes", to: "/user/$id/likes", title: msg`Liked`, icon: HeartIcon, query: { filter: "like" } },
} satisfies Record<string, ProfileSection>;

export const PROFILE_CAROUSEL_LIMIT = 20;
