import { msg } from "@lingui/core/macro";
import type { Icon } from "@phosphor-icons/react";
import { BooksIcon, FilmStripIcon, MonitorIcon, TelevisionIcon } from "@phosphor-icons/react";

export type AppNavItem = {
  title: ReturnType<typeof msg>;
  url: string;
  icon: Icon;
  mobileIcon?: Icon;
};

export const APP_NAV_ITEMS: AppNavItem[] = [
  { title: msg({ id: "nav.movies", message: "Movies" }), url: "/movies", icon: FilmStripIcon },
  { title: msg({ id: "nav.tv-shows", message: "TV Shows" }), url: "/tv", icon: TelevisionIcon },
  {
    title: msg({ id: "nav.library", message: "Library" }),
    url: "/downloads",
    icon: MonitorIcon,
    mobileIcon: BooksIcon,
  },
];
