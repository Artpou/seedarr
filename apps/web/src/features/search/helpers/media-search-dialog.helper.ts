import type { Media } from "@seedarr/sdk";
import type { LinkOptions } from "@tanstack/react-router";

export const MEDIA_SEARCH_DIALOG_LIMIT = 5;

export type MediaSearchDialogSectionId = "library" | "rated" | "watchlist" | "search" | "popular";

export interface MediaSearchDialogSection {
  id: MediaSearchDialogSectionId;
  items: Media[];
}

function mediaKey(media: Media): string {
  return `${media.type}-${media.id}`;
}

/** Keep category order and drop titles already shown in an earlier section. */
export function groupMediaSearchDialogSections(input: {
  library: Media[];
  rated: Media[];
  watchlist: Media[];
  catalog: Media[];
  catalogId: "search" | "popular";
}): MediaSearchDialogSection[] {
  const seen = new Set<string>();
  const take = (items: Media[]) => {
    const next: Media[] = [];
    for (const item of items) {
      const key = mediaKey(item);
      if (seen.has(key)) continue;
      seen.add(key);
      next.push(item);
    }
    return next;
  };

  return (
    [
      { id: "library", items: take(input.library) },
      { id: "rated", items: take(input.rated) },
      { id: "watchlist", items: take(input.watchlist) },
      { id: input.catalogId, items: take(input.catalog) },
    ] satisfies MediaSearchDialogSection[]
  ).filter((section) => section.items.length > 0);
}

export function mediaSearchDialogSeeMore(
  id: MediaSearchDialogSectionId,
  query: string,
  userId?: string,
): LinkOptions | undefined {
  switch (id) {
    case "library":
      return { to: "/downloads", search: query ? { q: query } : {} };
    case "rated":
      return userId ? { to: "/user/$id/reviewed", params: { id: userId }, search: {} } : undefined;
    case "watchlist":
      return userId ? { to: "/user/$id/watch-list", params: { id: userId }, search: {} } : undefined;
    case "search":
      return { to: "/search", search: { q: query, type: "movie" } };
    case "popular":
      return { to: "/movies", search: { type: "popular" } };
  }
}

/** Mix movie and TV rows so the empty-state Popular section is not movies-only. */
export function interleaveMedia(primary: Media[], secondary: Media[]): Media[] {
  const items: Media[] = [];
  const max = Math.max(primary.length, secondary.length);
  for (let index = 0; index < max; index++) {
    if (primary[index]) items.push(primary[index]);
    if (secondary[index]) items.push(secondary[index]);
  }
  return items;
}
