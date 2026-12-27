import { useEffect, useMemo, useState } from "react";

import { useQuery } from "@tanstack/react-query";
import { useDebounce } from "@uidotdev/usehooks";

import { SEARCH_INPUT_DEBOUNCE_MS } from "@/shared/constants/search";
import { useTmdbLocale } from "@/shared/hooks/use-tmdb-locale";

import { mediaQueries } from "@/features/media/hooks/media.queries";
import {
  groupMediaSearchDialogSections,
  interleaveMedia,
  MEDIA_SEARCH_DIALOG_LIMIT,
} from "@/features/search/helpers/media-search-dialog.helper";
import { shouldLoadSearchResults } from "@/routes/helpers/search-route.helper";

function localListQuery(filter: "downloaded" | "reviewed" | "watch-list", q: string) {
  return mediaQueries.results({
    filter,
    ...(q ? { q } : {}),
    page: 1,
    limit: MEDIA_SEARCH_DIALOG_LIMIT,
  });
}

export function useMediaSearchDialog(open: boolean) {
  const locale = useTmdbLocale();
  const [query, setQuery] = useState("");
  const debouncedQuery = useDebounce(query, SEARCH_INPUT_DEBOUNCE_MS);
  const liveQuery = query.trim();
  const trimmed = liveQuery.length === 0 ? "" : debouncedQuery.trim();
  const browsing = trimmed.length === 0;
  const tmdbEnabled = open && shouldLoadSearchResults(trimmed);
  const localEnabled = browsing || open;

  useEffect(() => {
    if (!open) setQuery("");
  }, [open]);

  const libraryQuery = useQuery({ ...localListQuery("downloaded", trimmed), enabled: localEnabled });
  const ratedQuery = useQuery({ ...localListQuery("reviewed", trimmed), enabled: localEnabled });
  const watchlistQuery = useQuery({ ...localListQuery("watch-list", trimmed), enabled: localEnabled });
  const tmdbQuery = useQuery({ ...mediaQueries.search(trimmed, locale), enabled: tmdbEnabled });
  const popularMoviesQuery = useQuery({ ...mediaQueries.trending("movie", locale), enabled: browsing });
  const popularTvQuery = useQuery({ ...mediaQueries.trending("tv", locale), enabled: browsing });

  const catalog = useMemo(() => {
    if (browsing) {
      return interleaveMedia(popularMoviesQuery.data ?? [], popularTvQuery.data ?? []).slice(
        0,
        MEDIA_SEARCH_DIALOG_LIMIT,
      );
    }
    return (tmdbQuery.data ?? []).slice(0, MEDIA_SEARCH_DIALOG_LIMIT);
  }, [browsing, popularMoviesQuery.data, popularTvQuery.data, tmdbQuery.data]);

  const sections = useMemo(
    () =>
      groupMediaSearchDialogSections({
        library: libraryQuery.data ?? [],
        rated: ratedQuery.data ?? [],
        watchlist: watchlistQuery.data ?? [],
        catalog,
        catalogId: browsing ? "popular" : "search",
      }),
    [browsing, catalog, libraryQuery.data, ratedQuery.data, watchlistQuery.data],
  );

  const catalogPending = browsing
    ? popularMoviesQuery.isPending || popularTvQuery.isPending
    : tmdbEnabled && tmdbQuery.isPending;
  const showSkeletons =
    open && (libraryQuery.isPending || ratedQuery.isPending || watchlistQuery.isPending || catalogPending);
  const showEmpty = liveQuery.length > 0 && !showSkeletons && sections.length === 0 && liveQuery === trimmed;
  const showBrowseEmpty = browsing && !showSkeletons && sections.length === 0;

  return {
    query,
    setQuery,
    liveQuery,
    browsing,
    sections,
    showSkeletons,
    showEmpty,
    showBrowseEmpty,
  };
}
