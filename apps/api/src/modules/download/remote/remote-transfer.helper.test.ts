import { eq } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { download } from "@/modules/download/download.schema";
import { media } from "@/modules/media/media.schema";
import { createTestDb, sampleTorrent, seedTestUser, testDbRef } from "@/tests/test.helper";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";

const { transferDirectory, resolveTransferPath, shouldDeleteLocalAfterTransfer, getActiveTorrent } = vi.hoisted(() => ({
  transferDirectory: vi.fn(),
  resolveTransferPath: vi.fn(),
  shouldDeleteLocalAfterTransfer: vi.fn(),
  getActiveTorrent: vi.fn(),
}));

vi.mock("@/modules/storage-config/remote/remote-storage.service", () => ({
  remoteStorageService: {
    transferDirectory,
    getMediaPaths: vi.fn().mockResolvedValue({ moviePath: "movies", tvPath: "tv" }),
    shouldDeleteLocalAfterTransfer,
  },
}));

vi.mock("@/modules/download/webtorrent/webtorrent-manager", () => ({
  torrentClient: {
    getActiveTorrent,
    markDestroying: vi.fn(),
    deleteActiveTorrent: vi.fn(),
    unmarkDestroying: vi.fn(),
  },
  UNMARK_DESTROYING_DELAY_MS: 1,
}));

vi.mock("@/modules/streaming/streaming-lease", () => ({
  waitUntilNoStreams: vi.fn().mockResolvedValue(undefined),
}));

vi.mock("@/modules/streaming/streaming-cache.helper", () => ({
  invalidateStreamSource: vi.fn(),
}));

vi.mock("@/modules/activity/activity.service", () => ({
  ActivityService: class {
    log = vi.fn();
  },
  activityFor: () => ({ log: vi.fn() }),
  trackRoute: async (_c: unknown, _input: unknown, fn: () => unknown) => fn(),
}));

const { isTransferInProgress, markTransferStarting, runRemoteTransfer } = await import("./remote-transfer.helper");

describe("remote-transfer.helper", () => {
  let tmpRoot: string;
  let previousDownloadsPath: string | undefined;
  const user = { id: "user-1", username: "u", role: "member" as const, createdAt: new Date() };

  beforeEach(async () => {
    tmpRoot = await fs.mkdtemp(path.join(os.tmpdir(), "seedarr-xfer-"));
    previousDownloadsPath = process.env.DOWNLOADS_PATH;
    process.env.DOWNLOADS_PATH = tmpRoot;
    testDbRef.current = createTestDb();
    seedTestUser(testDbRef.current, user);
    transferDirectory.mockReset().mockImplementation(async (_l, _r, onProgress) => {
      await onProgress?.(0.5);
      await onProgress?.(1);
    });
    resolveTransferPath.mockReset().mockResolvedValue("movies/Movie");
    shouldDeleteLocalAfterTransfer.mockReset().mockResolvedValue(false);
    getActiveTorrent.mockReset().mockReturnValue(undefined);
  });

  afterEach(async () => {
    process.env.DOWNLOADS_PATH = previousDownloadsPath;
    await fs.rm(tmpRoot, { recursive: true, force: true });
  });

  async function seedDoneDownload(id = "dl-1") {
    const folder = path.join(tmpRoot, "Movie");
    await fs.mkdir(folder);
    await fs.writeFile(path.join(folder, "Movie.mkv"), Buffer.alloc(100));

    testDbRef.current.insert(media).values({ id: 1, type: "movie", title: "Movie", imdbId: "tt1" }).run();

    testDbRef.current
      .insert(download)
      .values({
        id,
        userId: user.id,
        mediaId: 1,
        torrent: sampleTorrent({
          name: "Movie",
          done: true,
          length: 100,
          transferring: false,
          files: [{ name: "Movie.mkv", path: "Movie/Movie.mkv", length: 100, downloaded: 100, progress: 1 }],
        }),
        createdAt: new Date(),
      })
      .run();
  }

  it("markTransferStarting sets transferring flag", async () => {
    await seedDoneDownload();
    await markTransferStarting("dl-1");
    const row = await testDbRef.current.query.download.findFirst({ where: eq(download.id, "dl-1") });
    expect(row?.torrent?.transferring).toBe(true);
    expect(row?.torrent?.transferProgress).toBe(0);
  });

  it("runRemoteTransfer uploads and records the server files", async () => {
    await seedDoneDownload();
    await runRemoteTransfer("dl-1");

    const row = await testDbRef.current.query.download.findFirst({ where: eq(download.id, "dl-1") });
    expect(row?.remoteFiles).toEqual([{ path: "movies/Movie/Movie.mkv", size: 100 }]);
    expect(row?.torrent?.transferring).toBe(false);
    expect(row?.torrent?.transferProgress).toBe(1);
    expect(isTransferInProgress("dl-1")).toBe(false);
  });

  it("runRemoteTransfer uploads the library copy once the downloads one is gone", async () => {
    const libraryFile = path.join(tmpRoot, "library", "Movie (2020)", "Movie.mkv");
    await fs.mkdir(path.dirname(libraryFile), { recursive: true });
    await fs.writeFile(libraryFile, Buffer.alloc(100));
    await seedDoneDownload();
    await fs.rm(path.join(tmpRoot, "Movie"), { recursive: true });
    testDbRef.current
      .update(download)
      .set({ libraryFiles: [{ path: libraryFile, size: 100 }] })
      .run();

    await runRemoteTransfer("dl-1", { isAutoTransfer: true });

    expect(transferDirectory).toHaveBeenCalledWith(libraryFile, "movies/Movie/Movie.mkv", expect.any(Function));
    await expect(fs.access(libraryFile)).resolves.toBeUndefined();
  });

  it("keeps the downloads copy after auto-transfer while the library waits for it", async () => {
    await seedDoneDownload("dl-wait");
    testDbRef.current.update(download).set({ libraryFiles: [] }).run();
    shouldDeleteLocalAfterTransfer.mockResolvedValue(true);

    await runRemoteTransfer("dl-wait", { isAutoTransfer: true });

    const row = await testDbRef.current.query.download.findFirst({ where: eq(download.id, "dl-wait") });
    expect(row?.torrent).not.toBeNull();
    await expect(fs.stat(path.join(tmpRoot, "Movie", "Movie.mkv"))).resolves.toBeDefined();
  });

  it("runRemoteTransfer uploads a movie with its sidecar subtitle", async () => {
    const folder = path.join(tmpRoot, "Movie (2020)");
    await fs.mkdir(folder);
    await fs.writeFile(path.join(folder, "Movie.mkv"), Buffer.alloc(100));
    await fs.writeFile(path.join(folder, "Movie.EN.srt"), "sub");
    testDbRef.current
      .insert(media)
      .values({ id: 1, type: "movie", title: "Movie", imdbId: "tt1", release_date: "2020-01-01" })
      .run();
    testDbRef.current
      .insert(download)
      .values({
        id: "dl-sub",
        userId: user.id,
        mediaId: 1,
        torrent: sampleTorrent({
          name: "Movie (2020)",
          path: folder,
          done: true,
          length: 100,
          files: [{ name: "Movie.mkv", path: "Movie.mkv", length: 100, downloaded: 100, progress: 1 }],
        }),
        createdAt: new Date(),
      })
      .run();

    await runRemoteTransfer("dl-sub");

    expect(transferDirectory).toHaveBeenCalledWith(
      path.join(folder, "Movie.mkv"),
      "movies/Movie (2020)/Movie.mkv",
      expect.any(Function),
    );
    expect(transferDirectory).toHaveBeenCalledWith(
      path.join(folder, "Movie.EN.srt"),
      "movies/Movie (2020)/Movie.EN.srt",
      expect.any(Function),
    );
  });

  it("runRemoteTransfer uploads only the TV episode files inside Show (year)", async () => {
    const showDir = path.join(tmpRoot, "Show (2020)");
    await fs.mkdir(showDir);
    await fs.writeFile(path.join(showDir, "Show.S01E01.mkv"), Buffer.alloc(50));
    await fs.writeFile(path.join(showDir, "Show.S01E02.mkv"), Buffer.alloc(80));
    testDbRef.current
      .insert(media)
      .values({ id: 7, type: "tv", title: "Show", imdbId: "tt7", release_date: "2020-01-01" })
      .run();
    testDbRef.current
      .insert(download)
      .values({
        id: "dl-tv",
        userId: user.id,
        mediaId: 7,
        torrent: sampleTorrent({
          name: "Show (2020)",
          path: showDir,
          done: true,
          length: 80,
          files: [{ name: "Show.S01E02.mkv", path: "Show.S01E02.mkv", length: 80, downloaded: 80, progress: 1 }],
        }),
        createdAt: new Date(),
      })
      .run();

    await runRemoteTransfer("dl-tv");

    expect(transferDirectory).toHaveBeenCalledTimes(1);
    expect(transferDirectory).toHaveBeenCalledWith(
      path.join(showDir, "Show.S01E02.mkv"),
      "tv/Show (2020)/Show.S01E02.mkv",
      expect.any(Function),
    );
  });

  it("runRemoteTransfer keeps nested pack paths", async () => {
    const showDir = path.join(tmpRoot, "Show (2020)");
    const packDir = path.join(showDir, "Show.S01");
    await fs.mkdir(path.join(packDir, "Season 1", "Subs"), { recursive: true });
    await fs.mkdir(path.join(packDir, "Season 2", "Subs"), { recursive: true });
    await fs.writeFile(path.join(packDir, "Season 1", "S01E01.mkv"), Buffer.alloc(40));
    await fs.writeFile(path.join(packDir, "Season 1", "Subs", "English.srt"), "s1");
    await fs.writeFile(path.join(packDir, "Season 2", "S02E01.mkv"), Buffer.alloc(40));
    await fs.writeFile(path.join(packDir, "Season 2", "Subs", "English.srt"), "s2");
    testDbRef.current
      .insert(media)
      .values({ id: 7, type: "tv", title: "Show", imdbId: "tt7", release_date: "2020-01-01" })
      .run();
    testDbRef.current
      .insert(download)
      .values({
        id: "dl-pack",
        userId: user.id,
        mediaId: 7,
        torrent: sampleTorrent({
          name: "Show (2020)",
          path: showDir,
          done: true,
          length: 80,
          files: [
            { name: "S01E01.mkv", path: "Show.S01/Season 1/S01E01.mkv", length: 40, downloaded: 40, progress: 1 },
            { name: "English.srt", path: "Show.S01/Season 1/Subs/English.srt", length: 2, downloaded: 2, progress: 1 },
            { name: "S02E01.mkv", path: "Show.S01/Season 2/S02E01.mkv", length: 40, downloaded: 40, progress: 1 },
            { name: "English.srt", path: "Show.S01/Season 2/Subs/English.srt", length: 2, downloaded: 2, progress: 1 },
          ],
        }),
        createdAt: new Date(),
      })
      .run();

    await runRemoteTransfer("dl-pack");

    const remoteTargets = transferDirectory.mock.calls.map((call) => call[1]);
    expect(remoteTargets).toContain("tv/Show (2020)/Season 1/S01E01.mkv");
    expect(remoteTargets).toContain("tv/Show (2020)/Season 2/S02E01.mkv");
    expect(remoteTargets).toContain("tv/Show (2020)/Season 1/Subs/English.srt");
    expect(remoteTargets).toContain("tv/Show (2020)/Season 2/Subs/English.srt");
  });

  it("runRemoteTransfer uploads an unwrapped single file into the organized folder", async () => {
    await fs.writeFile(path.join(tmpRoot, "Movie.mkv"), Buffer.alloc(100));
    testDbRef.current.insert(media).values({ id: 1, type: "movie", title: "Movie", imdbId: "tt1" }).run();
    testDbRef.current
      .insert(download)
      .values({
        id: "dl-file",
        userId: user.id,
        mediaId: 1,
        torrent: sampleTorrent({
          name: "Movie.mkv",
          done: true,
          length: 100,
          files: [{ name: "Movie.mkv", path: "Movie.mkv", length: 100, downloaded: 100, progress: 1 }],
        }),
        createdAt: new Date(),
      })
      .run();

    await runRemoteTransfer("dl-file");

    expect(transferDirectory).toHaveBeenCalledWith(
      path.join(tmpRoot, "Movie.mkv"),
      "movies/Movie/Movie.mkv",
      expect.any(Function),
    );
  });

  it("rejects concurrent transfers", async () => {
    await seedDoneDownload();
    transferDirectory.mockImplementation(async () => {
      await new Promise((r) => setTimeout(r, 50));
    });

    const first = runRemoteTransfer("dl-1");
    await expect(runRemoteTransfer("dl-1")).rejects.toThrow(/already in progress/);
    await first;
  });

  it("rejects incomplete downloads", async () => {
    testDbRef.current
      .insert(download)
      .values({
        id: "dl-partial",
        userId: user.id,
        torrent: sampleTorrent({ name: "Movie", done: false, length: 10 }),
        createdAt: new Date(),
      })
      .run();

    await expect(runRemoteTransfer("dl-partial")).rejects.toThrow(/not complete/);
  });

  it("records error state when transfer fails", async () => {
    await seedDoneDownload("dl-fail");
    transferDirectory.mockRejectedValue(new Error("NAS down"));

    await expect(runRemoteTransfer("dl-fail")).rejects.toThrow(/NAS down/);
    const row = await testDbRef.current.query.download.findFirst({ where: eq(download.id, "dl-fail") });
    expect(row?.error).toContain("Remote transfer failed");
    expect(row?.torrent?.transferring).toBe(false);
  });

  it("deletes local files after auto-transfer when configured", async () => {
    await seedDoneDownload("dl-auto");
    shouldDeleteLocalAfterTransfer.mockResolvedValue(true);

    await runRemoteTransfer("dl-auto", { isAutoTransfer: true });

    const row = await testDbRef.current.query.download.findFirst({ where: eq(download.id, "dl-auto") });
    expect(row?.torrent).toBeNull();
    expect(row?.remoteFiles?.[0]?.path).toBe("movies/Movie/Movie.mkv");
    await expect(fs.stat(path.join(tmpRoot, "Movie"))).rejects.toThrow();
  });
});
