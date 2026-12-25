import { describe, expect, it } from "vitest";

import { isSubtitleInLanguage, subtitleMatchScore } from "./subtitle-match";

const VIDEO = "Shang-Chi.2021.1080p.WEBRip.x264-RARBG.mp4";

describe("subtitleMatchScore", () => {
  it("gives 100 to the same release name", () => {
    expect(subtitleMatchScore("Shang-Chi 2021 1080p WEBRip x264-RARBG", VIDEO)).toBe(100);
  });

  it("ranks source and group above resolution", () => {
    const sameSource = subtitleMatchScore("Shang-Chi.2021.720p.WEB-DL.x264-RARBG", VIDEO);
    const sameResolution = subtitleMatchScore("Shang-Chi.2021.1080p.BluRay.x264-SPARKS", VIDEO);

    expect(sameSource).toBeGreaterThan(sameResolution);
    expect(sameSource).toBeLessThan(100);
  });

  it("recognizes a bracketed YTS tag", () => {
    const video = "Movie.2026.1080p.WEBRip.x264.AAC5.1-[YTS.GG - YTS.BZ].mp4";

    expect(subtitleMatchScore("Movie.2026.1080p.WEBRip.x264-YTS.MX", video)).toBeGreaterThan(
      subtitleMatchScore("Movie.2026.1080p.WEBRip.x264-NTG", video),
    );
  });
});

describe("isSubtitleInLanguage", () => {
  it("reads the language tag at the end of the file name", () => {
    expect(isSubtitleInLanguage("Movie/Subs/English.srt", "EN")).toBe(true);
    expect(isSubtitleInLanguage("Movie/Movie.fr.sdh.srt", "FR")).toBe(true);
    expect(isSubtitleInLanguage("It.2017.1080p.srt", "IT")).toBe(false);
    expect(isSubtitleInLanguage("Movie/Movie.en.nfo", "EN")).toBe(false);
  });
});
