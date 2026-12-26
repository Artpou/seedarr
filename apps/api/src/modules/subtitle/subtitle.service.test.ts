import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { download } from "@/modules/download/download.schema";
import type { User } from "@/modules/user/user.schema";
import { createTestDb, sampleTorrent, seedTestUser, testDbRef } from "@/tests/test.helper";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { SubtitleService } from "./subtitle.service";

const SUBTITLE_ZIP =
  "UEsDBBQAAAAIAAiQmV08s8c8IAAAACgAAAAFAAAAcy5zcnQz5DIwsAIhQx0DAwMFXV07BaiAEUiAyyk/Lyu/tIgLAFBLAQIeAxQAAAAIAAiQmV08s8c8IAAAACgAAAAFAAAAAAAAAAEAAACkgQAAAABzLnNydFBLBQYAAAAAAQABADMAAABDAAAAAAA=";

const user = {
  id: "user-1",
  username: "u",
  role: "member" as const,
  createdAt: new Date(),
} as User;

let downloadsRoot: string;

describe("SubtitleService.download", () => {
  beforeEach(async () => {
    downloadsRoot = await fs.mkdtemp(path.join(os.tmpdir(), "seedarr-sub-dest-"));
    vi.stubEnv("DOWNLOADS_PATH", downloadsRoot);
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response(Buffer.from(SUBTITLE_ZIP, "base64"))),
    );

    testDbRef.current = createTestDb();
    seedTestUser(testDbRef.current, user);
  });

  afterEach(async () => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
    await fs.rm(downloadsRoot, { recursive: true, force: true });
  });

  it("saves a subtitle next to a movie in Title (year)", async () => {
    const folder = path.join(downloadsRoot, "Dune (2021)");
    await fs.mkdir(folder);
    await fs.writeFile(path.join(folder, "Dune.mkv"), "video");
    testDbRef.current
      .insert(download)
      .values({
        id: "dl-1",
        userId: user.id,
        torrent: sampleTorrent({
          name: "Dune (2021)",
          path: folder,
          files: [{ name: "Dune.mkv", path: "Dune.mkv", length: 5, downloaded: 2, progress: 0.4 }],
        }),
        createdAt: new Date(),
      })
      .run();

    const saved = await new SubtitleService(user).downloadForDownload("dl-1", "/dl/abc.zip", "EN", "Dune");
    expect(saved.relativePath).toBe("Dune (2021)/Dune.EN.srt");
    await expect(fs.readFile(path.join(folder, "Dune.EN.srt"), "utf8")).resolves.toContain("Bonjour");
  });

  it("saves a single-file subtitle next to the video at the downloads root", async () => {
    await fs.writeFile(path.join(downloadsRoot, "Movie.mkv"), "video");
    testDbRef.current
      .insert(download)
      .values({
        id: "dl-1",
        userId: user.id,
        torrent: sampleTorrent({
          name: "Movie.mkv",
          path: downloadsRoot,
          files: [{ name: "Movie.mkv", path: "Movie.mkv", length: 5, downloaded: 2, progress: 0.4 }],
        }),
        createdAt: new Date(),
      })
      .run();

    const saved = await new SubtitleService(user).downloadForDownload("dl-1", "/dl/abc.zip", "EN", "Movie");
    expect(saved.relativePath).toBe("Movie.EN.srt");
    await expect(fs.readFile(path.join(downloadsRoot, "Movie.EN.srt"), "utf8")).resolves.toContain("Bonjour");
  });

  it("saves next to a wrapped video", async () => {
    const folder = path.join(downloadsRoot, "Movie");
    await fs.mkdir(folder);
    await fs.writeFile(path.join(folder, "Movie.mkv"), "video");
    testDbRef.current
      .insert(download)
      .values({
        id: "dl-1",
        userId: user.id,
        torrent: sampleTorrent({
          name: "Movie",
          path: downloadsRoot,
          done: true,
          files: [{ name: "Movie.mkv", path: "Movie/Movie.mkv", length: 5, downloaded: 5, progress: 1 }],
        }),
        createdAt: new Date(),
      })
      .run();

    const saved = await new SubtitleService(user).downloadForDownload("dl-1", "/dl/abc.zip", "EN", "Movie");
    expect(saved.relativePath).toBe("Movie/Movie.EN.srt");
  });
});
