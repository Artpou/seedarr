import type { Media } from "@seedarr/sdk";
import { describe, expect, it } from "vitest";

import { groupMediaSearchDialogSections, interleaveMedia } from "./media-search-dialog.helper";

function media(id: number, type: Media["type"] = "movie"): Media {
  return { id, type, title: `${type}-${id}` } as Media;
}

describe("groupMediaSearchDialogSections", () => {
  it("keeps library, rated, watchlist, then catalog and drops duplicates", () => {
    const sections = groupMediaSearchDialogSections({
      library: [media(1), media(2)],
      rated: [media(2), media(3)],
      watchlist: [media(3), media(4)],
      catalog: [media(1), media(5), media(5, "tv")],
      catalogId: "search",
    });

    expect(sections.map((section) => [section.id, section.items.map((item) => `${item.type}-${item.id}`)])).toEqual([
      ["library", ["movie-1", "movie-2"]],
      ["rated", ["movie-3"]],
      ["watchlist", ["movie-4"]],
      ["search", ["movie-5", "tv-5"]],
    ]);
  });

  it("omits empty sections and can label the catalog as popular", () => {
    expect(
      groupMediaSearchDialogSections({
        library: [],
        rated: [media(3)],
        watchlist: [],
        catalog: [media(8)],
        catalogId: "popular",
      }),
    ).toEqual([
      { id: "rated", items: [media(3)] },
      { id: "popular", items: [media(8)] },
    ]);
  });
});

describe("interleaveMedia", () => {
  it("alternates movies and TV shows", () => {
    expect(interleaveMedia([media(1), media(2)], [media(3, "tv")]).map((item) => `${item.type}-${item.id}`)).toEqual([
      "movie-1",
      "tv-3",
      "movie-2",
    ]);
  });
});
