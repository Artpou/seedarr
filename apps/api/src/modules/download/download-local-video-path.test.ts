import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { Download } from "@/modules/download/download.schema";
import fs from "node:fs/promises";
import path from "node:path";
import { getMediaDownloadsFolder, listDownloadVideoSearchDirs, resolveDownloadLocalVideo } from "./paths.helper";

const { mediaRepository } = await import("@/modules/media/media.repository");

describe("download-local-video-path.helper", () => {
  let tmpRoot: string;
  const envBackup: Record<string, string | undefined> = {};

  beforeEach(async () => {
    tmpRoot = await fs.mkdtemp(path.join(process.cwd(), "seedarr-video-path-"));
    for (const key of ["DOWNLOADS_PATH", "HARDLINK_PATH", "HARDLINK_MOVIE_PATH", "HARDLINK_TV_PATH"]) {
      envBackup[key] = process.env[key];
    }
    process.env.DOWNLOADS_PATH = path.join(tmpRoot, "downloads");
    await fs.mkdir(process.env.DOWNLOADS_PATH, { recursive: true });
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    for (const [key, value] of Object.entries(envBackup)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
    await fs.rm(tmpRoot, { recursive: true, force: true });
  });

  it("prefers library movie path when staging was removed", async () => {
    process.env.HARDLINK_PATH = path.join(tmpRoot, "lib");
    process.env.HARDLINK_MOVIE_PATH = "movies";
    const libDir = path.join(tmpRoot, "lib", "movies", "Dune (2021)");
    await fs.mkdir(libDir, { recursive: true });
    const videoPath = path.join(libDir, "dune.mkv");
    await fs.writeFile(videoPath, "video");

    const download = {
      id: "d1",
      mediaId: 42,
      torrent: { done: true, name: "Dune.2021.1080p" },
    } as unknown as Download;

    vi.spyOn(mediaRepository, "find").mockResolvedValue({
      id: 42,
      type: "movie",
      title: "Dune",
      release_date: "2021-01-01",
    } as never);

    const resolved = await resolveDownloadLocalVideo(download);
    expect(resolved?.filePath).toBe(videoPath);

    const dirs = await listDownloadVideoSearchDirs(download);
    expect(dirs[0]).toBe(libDir);
  });

  it("finds a wrapped single-file video from the persisted folder path", async () => {
    const folder = path.join(process.env.DOWNLOADS_PATH ?? "", "Movie");
    await fs.mkdir(folder, { recursive: true });
    const videoPath = path.join(folder, "Movie.mkv");
    await fs.writeFile(videoPath, "video");

    const download = {
      id: "d2",
      torrent: {
        done: true,
        name: "Movie",
        path: process.env.DOWNLOADS_PATH,
        files: [{ path: "Movie/Movie.mkv", name: "Movie.mkv", length: 5 }],
      },
    } as unknown as Download;

    const resolved = await resolveDownloadLocalVideo(download);
    expect(resolved?.filePath).toBe(videoPath);
  });

  it("finds the requested TV episode inside Show (year)", async () => {
    const folder = path.join(process.env.DOWNLOADS_PATH ?? "", "Show (2020)");
    await fs.mkdir(folder, { recursive: true });
    await fs.writeFile(path.join(folder, "Show.S01E01.mkv"), "episode-one-longer");
    const episodeTwo = path.join(folder, "Show.S01E02.mkv");
    await fs.writeFile(episodeTwo, "ep2");

    const download = {
      id: "d-tv",
      torrent: {
        done: true,
        name: "Show (2020)",
        path: folder,
        files: [{ path: "Show.S01E02.mkv", name: "Show.S01E02.mkv", length: 3 }],
        tvScope: { available: [{ season: 1, episode: 2 }], wanted: [{ season: 1, episode: 2 }] },
      },
    } as unknown as Download;

    const resolved = await resolveDownloadLocalVideo(download);
    expect(resolved?.filePath).toBe(episodeTwo);
  });

  it("finds a movie stored in Title (year)", async () => {
    const folder = path.join(process.env.DOWNLOADS_PATH ?? "", "Dune (2021)");
    await fs.mkdir(folder, { recursive: true });
    const videoPath = path.join(folder, "Dune.mkv");
    await fs.writeFile(videoPath, "video");

    const download = {
      id: "d4",
      torrent: {
        done: true,
        name: "Dune (2021)",
        path: folder,
        files: [{ path: "Dune.mkv", name: "Dune.mkv", length: 5 }],
      },
    } as unknown as Download;

    const resolved = await resolveDownloadLocalVideo(download);
    expect(resolved?.filePath).toBe(videoPath);
  });

  it("finds an unwrapped single-file video at the downloads root", async () => {
    const videoPath = path.join(process.env.DOWNLOADS_PATH ?? "", "Movie.mkv");
    await fs.writeFile(videoPath, "video");

    const download = {
      id: "d3",
      torrent: {
        done: true,
        name: "Movie.mkv",
        path: process.env.DOWNLOADS_PATH,
        files: [{ path: "Movie.mkv", name: "Movie.mkv", length: 5 }],
      },
    } as unknown as Download;

    const resolved = await resolveDownloadLocalVideo(download);
    expect(resolved?.filePath).toBe(videoPath);
  });
});

describe("download-staging-path.helper", () => {
  it("builds Show (year) without season folder", () => {
    const folder = getMediaDownloadsFolder({ type: "tv", title: "The Simpsons", release_date: "1989-12-17" });
    expect(folder).toBe("The Simpsons (1989)");
  });

  it("builds Title (year) for movies", () => {
    expect(getMediaDownloadsFolder({ type: "movie", title: "Dune", release_date: "2021-01-01" })).toBe("Dune (2021)");
  });
});
