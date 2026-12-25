import { msg } from "@lingui/core/macro";
import type { ListMediaQuery } from "@seedarr/contracts";
import { BookmarkIcon, EyeIcon, HeartIcon, type LucideIcon, StarIcon } from "lucide-react";

export type ProfileSection = {
  id: "history" | "top-rated" | "watch-list" | "likes";
  to: "/user/$id/history" | "/user/$id/top-rated" | "/user/$id/watch-list" | "/user/$id/likes";
  title: ReturnType<typeof msg>;
  icon: LucideIcon;
  query: Pick<ListMediaQuery, "filter" | "sortBy" | "sortOrder">;
};

/** One carousel on the profile and its "See more" page, in display order. */
export const PROFILE_SECTIONS = {
  recentlyViewed: {
    id: "history",
    to: "/user/$id/history",
    title: msg`Recently viewed`,
    icon: EyeIcon,
    query: { filter: "history" },
  },
  topRated: {
    id: "top-rated",
    to: "/user/$id/top-rated",
    title: msg`Top rated`,
    icon: StarIcon,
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
