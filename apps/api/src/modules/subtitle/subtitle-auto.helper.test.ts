import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { download, type TorrentLiveData } from "@/modules/download/download.schema";
import { media } from "@/modules/media/media.schema";
import { user } from "@/modules/user/user.schema";
import { createTestDb, testDbRef } from "@/tests/test.helper";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { autoDownloadSubtitle } from "./subtitle-auto.helper";

/** Zip holding one `s.srt`. */
const SUBTITLE_ZIP =
  "UEsDBBQAAAAIAAiQmV08s8c8IAAAACgAAAAFAAAAcy5zcnQz5DIwsAIhQx0DAwMFXV07BaiAEUiAyyk/Lyu/tIgLAFBLAQIeAxQAAAAIAAiQmV08s8c8IAAAACgAAAAFAAAAAAAAAAEAAACkgQAAAABzLnNydFBLBQYAAAAAAQABADMAAABDAAAAAAA=";

const VIDEO = "Movie/Movie.2020.1080p.WEBRip.x264-AAA.mp4";

let downloadsRoot: string;

const fetchMock = vi.fn(async (input: string) =>
  input.includes("/api/v1/subtitles")
    ? Response.json({
        subtitles: [
          { release_name: "Movie.2020.1080p.BluRay.x264-BBB", url: "/bluray.zip", hi: false },
          { release_name: "Movie.2020.720p.WEBRip.x264-AAA", url: "/web.zip", hi: false },
        ],
      })
    : new Response(Buffer.from(SUBTITLE_ZIP, "base64")),
);

describe("autoDownloadSubtitle", () => {
  beforeEach(async () => {
    downloadsRoot = await fs.mkdtemp(path.join(os.tmpdir(), "seedarr-subs-"));
    vi.stubEnv("DOWNLOADS_PATH", downloadsRoot);
    vi.stubEnv("SUBDL_API_KEY", "test-key");
    vi.stubGlobal("fetch", fetchMock);
    fetchMock.mockClear();

    testDbRef.current = createTestDb();
    testDbRef.current
      .insert(user)
      .values({ id: "user-1", username: "u", password: "x", autoSubtitleLanguage: "FR" })
      .run();
    testDbRef.current.insert(media).values({ id: 500, type: "movie", title: "Movie", imdbId: "tt1" }).run();
    const torrent = {
      path: downloadsRoot,
      files: [{ name: path.basename(VIDEO), path: VIDEO, length: 10, downloaded: 0, progress: 0 }],
    } as unknown as TorrentLiveData;
    testDbRef.current.insert(download).values({ id: "dl-1", userId: "user-1", mediaId: 500, torrent }).run();
  });

  afterEach(async () => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
    await fs.rm(downloadsRoot, { recursive: true, force: true });
  });

  it("searches nothing when the torrent already ships the language in a Subs folder", async () => {
    const files = [VIDEO, "Movie/Subs/fre.srt"].map((file) => ({ name: path.basename(file), path: file, length: 10 }));
    testDbRef.current
      .update(download)
      .set({ torrent: { path: downloadsRoot, files } as unknown as TorrentLiveData })
      .run();

    await autoDownloadSubtitle("dl-1");

    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("saves the closest match next to the video, only once", async () => {
    await autoDownloadSubtitle("dl-1");

    const saved = path.join(downloadsRoot, "Movie", "Movie.2020.1080p.WEBRip.x264-AAA.FR.srt");
    await expect(fs.readFile(saved, "utf8")).resolves.toContain("Bonjour");
    expect(fetchMock.mock.calls[1]?.[0]).toContain("/web.zip");

    fetchMock.mockClear();
    await autoDownloadSubtitle("dl-1");
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
