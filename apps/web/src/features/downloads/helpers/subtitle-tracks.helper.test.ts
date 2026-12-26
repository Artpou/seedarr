import { describe, expect, it, vi } from "vitest";

import { buildSubtitleTracks, resolveSubtitleTracksToBlobs } from "./subtitle-tracks.helper";

describe("subtitle-tracks.helper", () => {
  it("builds one track per file listed by the server", () => {
    const tracks = buildSubtitleTracks("dl-1", ["Movie.srt", "Subs/fre.srt"]);

    expect(tracks.map((track) => track.src)).toEqual([
      "/streaming/dl-1/subtitles/Movie.srt",
      `/streaming/dl-1/subtitles/${encodeURIComponent("Subs/fre.srt")}`,
    ]);
    expect(tracks[1]).toMatchObject({ label: "French", srclang: "fr-1" });
    expect(tracks.filter((track) => track.default)).toHaveLength(1);
  });

  it("gives each recognized language its flag, variants included", () => {
    const flags = buildSubtitleTracks("dl-1", [
      "Subs/fre.srt",
      "Subs/Canadian.fre.srt",
      "Subs/SDH.eng.HI.srt",
      "Subs/cze.srt",
      "Movie.2020.WEBRip.srt",
    ]).map((track) => track.flag?.split("/").pop());

    expect(flags).toEqual(["fr.svg", "ca.svg", "us.svg", "cz.svg", undefined]);
  });

  it("fetches subtitle text and builds blob URLs for movi", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({
        ok: true,
        text: async () => "1\n00:00:01,000 --> 00:00:02,000\nHi\n",
      }),
    );
    vi.stubGlobal(
      "URL",
      Object.assign(URL, {
        createObjectURL: vi.fn(() => "blob:track-1"),
      }),
    );

    const result = await resolveSubtitleTracksToBlobs([
      {
        kind: "subtitles",
        label: "English",
        srclang: "en",
        src: "/streaming/dl-1/subtitles/a.srt",
        default: true,
        format: "vtt",
      },
    ]);

    expect(result.tracks[0].src).toBe("blob:track-1");
    expect(result.blobUrls).toEqual(["blob:track-1"]);
    vi.unstubAllGlobals();
  });
});
