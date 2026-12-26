import type { SubdlSubtitle } from "@seedarr/sdk";
import { describe, expect, it } from "vitest";

import { collectAddedSubtitleLanguages, rankSubtitles } from "./subtitle.helper";

describe("collectAddedSubtitleLanguages", () => {
  it("recognizes three-letter codes and full names", () => {
    const languages = collectAddedSubtitleLanguages([
      "Movie.2020.WEBRip.srt",
      "Subs/English.srt",
      "Subs/Canadian.fre.srt",
      "Subs/spa.srt",
      "Subs/ger.srt",
      "Subs/Brazilian.por.srt",
      "Subs/dut.srt",
      "Subs/pol.srt",
    ]);

    expect([...languages].sort()).toEqual(["DE", "EN", "ES", "FR", "NL", "PL", "PT"]);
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
