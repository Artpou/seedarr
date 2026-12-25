import type { SubdlSubtitle } from "@seedarr/sdk";
import { describe, expect, it } from "vitest";

import { collectAddedSubtitleLanguages, rankSubtitles } from "./subtitle.helper";

describe("collectAddedSubtitleLanguages", () => {
  it("detects external and torrent subtitle languages", () => {
    const languages = collectAddedSubtitleLanguages(
      "Movie Title",
      ["Movie Title/Movie Title.FR.srt"],
      ["Movie Title.en.srt", "readme.txt"],
    );

    expect(languages.has("FR")).toBe(true);
    expect(languages.has("EN")).toBe(true);
  });
});

describe("rankSubtitles", () => {
  it("puts the closest release first", () => {
    const subtitles = [
      { release_name: "Movie.2020.1080p.BluRay-AAA", url: "1" },
      { release_name: "Movie.2020.1080p.WEBRip-BBB", url: "2" },
    ] as SubdlSubtitle[];

    const [best] = rankSubtitles(subtitles, "Movie.2020.1080p.WEBRip-BBB.mp4");

    expect(best).toMatchObject({ sub: { url: "2" }, score: 100 });
  });
});
