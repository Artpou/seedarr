import { useCallback, useEffect, useId, useRef, useState } from "react";

import { useLingui } from "@lingui/react/macro";
import { MagnifyingGlassIcon } from "@phosphor-icons/react";
import { useLocation, useNavigate } from "@tanstack/react-router";

import { cn } from "@/lib/utils";
import { controlSurfaceFocusClass, topbarControlHeightClass } from "@/shared/ui/control-surface";
import { Input } from "@/shared/ui/input";
import { Kbd } from "@/shared/ui/kbd";
import { TvFocusable } from "@/shared/ui/tv/tv-focusable";

import { MediaSearchDialog } from "@/features/search/media-search-dialog";
import { useTvMode } from "@/features/tv-mode/tv-mode-store";
import { isSearchPath, type SearchRouteType } from "@/routes/helpers/search-route.helper";
import { useTopbarSearchRoute } from "./use-topbar-search-route";

type TopbarGlobalSearchProps = {
  defaultType?: SearchRouteType;
  classNameWrapper?: string;
  autoFocus?: boolean;
};

export function TopbarGlobalSearch({ defaultType, classNameWrapper, autoFocus }: TopbarGlobalSearchProps) {
  const { t } = useLingui();
  const tvMode = useTvMode();
  const navigate = useNavigate();
  const location = useLocation();
  const { query, setQuery } = useTopbarSearchRoute(defaultType);
  const onSearchRoute = isSearchPath(location.pathname);
  const pendingTvInputFocus = useRef(false);
  const inputId = useId();
  const [dialogOpen, setDialogOpen] = useState(false);

  const wrapperClass = classNameWrapper ?? "min-w-0 flex-1";

  const resolveType = (): SearchRouteType => defaultType ?? (location.pathname.startsWith("/tv") ? "tv" : "movie");

  const openSearchPage = () => {
    pendingTvInputFocus.current = true;
    void navigate({
      to: "/search",
      search: {
        q: query,
        type: resolveType(),
        mode: "tv",
      } as { q: string; type: SearchRouteType; mode: string },
      resetScroll: false,
    });
  };

  const focusSearchInput = useCallback(() => {
    document.getElementById(inputId)?.focus();
  }, [inputId]);

  useEffect(() => {
    if (!tvMode || !onSearchRoute || !pendingTvInputFocus.current) return;
    pendingTvInputFocus.current = false;
    const frame = requestAnimationFrame(() => focusSearchInput());
    return () => cancelAnimationFrame(frame);
  }, [tvMode, onSearchRoute, focusSearchInput]);

  useEffect(() => {
    if (tvMode) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (!(event.metaKey || event.ctrlKey) || event.key.toLowerCase() !== "k") return;
      event.preventDefault();
      setDialogOpen(true);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [tvMode]);

  useEffect(() => {
    if (!tvMode && autoFocus) setDialogOpen(true);
  }, [autoFocus, tvMode]);

  if (!tvMode) {
    const isApple =
      typeof navigator !== "undefined" && /Mac|iPhone|iPad|iPod/.test(navigator.platform || navigator.userAgent);

    return (
      <>
        <div className={cn(wrapperClass, "max-w-none lg:max-w-none")}>
          <button
            type="button"
            className={cn(
              topbarControlHeightClass,
              controlSurfaceFocusClass,
              "flex w-full cursor-pointer items-center gap-2 rounded-full border border-border bg-transparent py-1 pr-3 pl-4 text-left shadow-none hover:bg-muted/25",
            )}
            aria-label={t`Search`}
            onClick={() => setDialogOpen(true)}
          >
            <MagnifyingGlassIcon className="size-4 shrink-0 text-muted-foreground/80" />
            <span className="min-w-0 flex-1 truncate text-sm text-muted-foreground/80">
              {t`Search movies, TV shows...`}
            </span>
            <Kbd className="hidden md:inline-flex">{isApple ? "⌘K" : "Ctrl+K"}</Kbd>
          </button>
        </div>
        <MediaSearchDialog open={dialogOpen} onOpenChange={setDialogOpen} />
      </>
    );
  }

  const tvTopbarLauncher = !onSearchRoute;

  const field = (
    <Input
      id={inputId}
      type="search"
      search
      autoFocus={autoFocus ?? onSearchRoute}
      variant="ghost"
      classNameWrapper={wrapperClass}
      className="rounded-full"
      placeholder={t`Search movies, TV shows...`}
      value={query}
      onChange={(e) => setQuery(e.target.value)}
      aria-label={t`Search`}
      readOnly={tvTopbarLauncher}
      tabIndex={tvTopbarLauncher ? -1 : undefined}
      onClick={(e) => {
        if (tvTopbarLauncher) e.preventDefault();
      }}
    />
  );

  if (onSearchRoute) {
    return (
      <TvFocusable
        focusRoot
        tv={{
          focusKey: "NAV-SEARCH",
          onPress: focusSearchInput,
          accessibilityLabel: t`Search`,
        }}
        className={cn(wrapperClass, "rounded-full")}
      >
        {field}
      </TvFocusable>
    );
  }

  return (
    <TvFocusable
      focusRoot
      tv={{
        focusKey: "NAV-SEARCH",
        onPress: openSearchPage,
        accessibilityLabel: t`Search`,
      }}
      className={cn(wrapperClass, "rounded-full")}
    >
      {field}
    </TvFocusable>
  );
}
