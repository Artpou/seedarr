import type { Icon } from "@phosphor-icons/react";
import { FilmSlateIcon, SparkleIcon, SquaresFourIcon, TranslateIcon, TrophyIcon } from "@phosphor-icons/react";

import type { MovieDiscoverSearch, TvDiscoverSearch } from "@/features/media/helpers/discover-search.helper";

export function discoverScopedTitleIcon(search: Partial<MovieDiscoverSearch | TvDiscoverSearch>): Icon {
  if (search.type === "popular") return SparkleIcon;
  if (search.type === "new") return FilmSlateIcon;
  if (search.lang) return TranslateIcon;
  if (search.type === "top_rated" || search.type === "top-rated") return TrophyIcon;
  return SquaresFourIcon;
}
