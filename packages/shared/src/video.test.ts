import { describe, expect, it } from "vitest";

import { isSubtitleFile } from "./subtitles";
import { isVideoFile } from "./video";

describe("media file detection", () => {
  it("ignores the metadata files macOS writes on exFAT drives", () => {
    expect(isVideoFile("/Volumes/USB/Dune/._Dune.mkv")).toBe(false);
    expect(isSubtitleFile("._Dune.fr.srt")).toBe(false);
    expect(isVideoFile("/Volumes/USB/Dune/Dune._.mkv")).toBe(true);
  });
});
