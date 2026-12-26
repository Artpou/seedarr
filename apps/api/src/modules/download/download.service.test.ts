import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { TorrentLiveData } from "@/modules/download/download.schema";
import { download } from "@/modules/download/download.schema";
import { media } from "@/modules/media/media.schema";
import { createTestDb, sampleTorrent, seedTestUser, testDbRef } from "@/tests/test.helper";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { DownloadService } from "./download.service";

const { isEnabled, isAvailable, removeFiles, pauseTorrent, destroyLocalTorrentFiles } = vi.hoisted(() => ({
  isEnabled: vi.fn(),
  isAvailable: vi.fn(),
  removeFiles: vi.fn(),
  pauseTorrent: vi.fn(),
  destroyLocalTorrentFiles: vi.fn(),
}));

vi.mock("@/modules/storage-config/remote/remote-storage.service", () => ({
  remoteStorageService: {
    isEnabled,
    isAvailable,
    removeFiles,
    getDiskSpace: vi.fn().mockResolvedValue(null),
    getProtocol: vi.fn().mockResolvedValue(null),
  },
}));

vi.mock("./webtorrent/webtorrent.service", () => ({
  pauseTorrent,
  resumeTorrent: vi.fn().mockResolvedValue({ success: true }),
  recheckTorrent: vi.fn().mockResolvedValue({ success: true }),
  reannounceTorrent: vi.fn().mockResolvedValue({ success: true }),
  destroyLocalTorrentFiles,
}));

vi.mock("./remote/remote-transfer.helper", () => ({
  isTransferInProgress: vi.fn().mockReturnValue(false),
  markTransferStarting: vi.fn().mockResolvedValue(undefined),
  runRemoteTransfer: vi.fn().mockResolvedValue(undefined),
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

vi.mock("@/modules/download/local/local-file.helper", () => ({
  getDownloadableFile: vi.fn().mockResolvedValue({ fileName: "a.mkv", size: 1, filePath: "/tmp/a.mkv" }),
  getLocalDiskSpace: vi.fn().mockResolvedValue({ used: 100, total: 1000 }),
}));

describe("DownloadService", () => {
  const user = { id: "user-1", username: "u", role: "member" as const, createdAt: new Date() };
  let service: DownloadService;

  beforeEach(() => {
    testDbRef.current = createTestDb();
    seedTestUser(testDbRef.current, user);
    service = new DownloadService(user as never);
    isEnabled.mockReset().mockResolvedValue(true);
    isAvailable.mockReset().mockResolvedValue(true);
    removeFiles.mockReset().mockResolvedValue(undefined);
    pauseTorrent.mockReset().mockResolvedValue({ success: true });
    destroyLocalTorrentFiles.mockReset();
  });

  function seedDownload(
    id: string,
    overrides: {
      mediaId?: number | null;
      libraryFiles?: { path: string; size: number }[] | null;
      remoteFiles?: { path: string; size: number }[] | null;
      size?: number | null;
      torrent?: Partial<TorrentLiveData>;
    } = {},
  ) {
    const { torrent: torrentOverrides, ...rest } = overrides;
    testDbRef.current
      .insert(download)
      .values({
        id,
        userId: user.id,
        torrent: sampleTorrent({ name: "Movie", done: true, length: 1000, ...torrentOverrides }),
        size: 1000,
        createdAt: new Date(),
        ...rest,
      })
      .run();
  }

  it("getStats aggregates size and speeds", async () => {
    testDbRef.current.insert(media).values({ id: 1, type: "movie", title: "A", imdbId: "tt1" }).run();
    testDbRef.current.insert(media).values({ id: 2, type: "tv", title: "B", imdbId: "tt2" }).run();
    seedDownload("dl-1", { mediaId: 1 });
    seedDownload("dl-2", {
      mediaId: 2,
      torrent: {
        name: "Active",
        done: false,
        paused: false,
        length: 500,
        downloadSpeed: 100,
        uploadSpeed: 10,
        numPeers: 3,
      },
      size: 500,
    });

    await expect(service.getStats()).resolves.toEqual({
      count: 2,
      totalSize: 1500,
      movies: { count: 1, totalSize: 1000 },
      tv: { count: 1, totalSize: 500 },
      downloadSpeed: 100,
      uploadSpeed: 10,
      activeDownloads: 1,
      activeUploads: 1,
      peers: 3,
      storage: {
        local: { seedarrUsed: 1500, diskUsed: 100, diskTotal: 1000 },
        remote: null,
      },
    });
  });

  it("getByMediaId filters downloads", async () => {
    testDbRef.current.insert(media).values({ id: 7, type: "movie", title: "X", imdbId: "tt7" }).run();
    seedDownload("dl-1", { mediaId: 7 });
    seedDownload("dl-2", { mediaId: null });

    const rows = await service.getByMediaId(7);
    expect(rows).toHaveLength(1);
    expect(rows[0].id).toBe("dl-1");
  });

  it("createFileToken returns a signed token", () => {
    const { token } = service.createFileToken("dl-1");
    expect(token).toContain(".");
  });

  it("transfer validates preconditions", async () => {
    seedDownload("dl-incomplete", { torrent: { name: "X", done: false } });
    await expect(service.transfer("dl-incomplete")).rejects.toThrow(/not complete/);

    seedDownload("dl-remote", { remoteFiles: [{ path: "movies/X/a.mkv", size: 10 }] });
    await expect(service.transfer("dl-remote")).rejects.toThrow(/Already present/);

    isEnabled.mockResolvedValue(false);
    seedDownload("dl-ok");
    await expect(service.transfer("dl-ok")).rejects.toThrow(/not enabled/);
  });

  it("transfer starts when remote is available", async () => {
    seedDownload("dl-ok");
    await expect(service.transfer("dl-ok")).resolves.toEqual({ success: true });
  });

  it("reassignMedia updates mediaId", async () => {
    testDbRef.current.insert(media).values({ id: 99, type: "movie", title: "Y", imdbId: "tt99" }).run();
    seedDownload("dl-1", { mediaId: null });
    await expect(service.reassignMedia("dl-1", 99)).resolves.toEqual({ success: true });
    const row = await testDbRef.current.query.download.findFirst({ where: eq(download.id, "dl-1") });
    expect(row?.mediaId).toBe(99);
  });

  it("delete dbOnly requires admin", async () => {
    seedDownload("dl-1");
    await expect(service.delete("dl-1", { dbOnly: true })).rejects.toThrow();
  });

  it("delete removes owned download", async () => {
    seedDownload("dl-1");
    await expect(service.delete("dl-1", { scope: "all" })).resolves.toEqual({ success: true });
    const row = await testDbRef.current.query.download.findFirst({ where: eq(download.id, "dl-1") });
    expect(row).toBeUndefined();
    expect(destroyLocalTorrentFiles).toHaveBeenCalled();
  });

  const row = (id: string) => testDbRef.current.query.download.findFirst({ where: eq(download.id, id) });

  async function withLibrary(run: (file: { path: string; size: number }, library: string) => Promise<void>) {
    const library = await fs.mkdtemp(path.join(os.tmpdir(), "seedarr-lib-"));
    const previous = process.env.HARDLINK_PATH;
    process.env.HARDLINK_PATH = library;
    const file = { path: path.join(library, "Dune (2021)", "Dune.mkv"), size: 5 };
    await fs.mkdir(path.dirname(file.path));
    await fs.writeFile(file.path, "video");
    try {
      await run(file, library);
    } finally {
      if (previous === undefined) delete process.env.HARDLINK_PATH;
      else process.env.HARDLINK_PATH = previous;
      await fs.rm(library, { recursive: true, force: true });
    }
  }

  it("delete removes the library files and their emptied folder", async () => {
    await withLibrary(async (file, library) => {
      seedDownload("dl-1", { libraryFiles: [file] });
      await service.delete("dl-1", { scope: "all" });
      expect(await row("dl-1")).toBeUndefined();
      await expect(fs.readdir(library)).resolves.toEqual([]);
    });
  });

  it("delete changes nothing while the library disk is away", async () => {
    await withLibrary(async (file) => {
      seedDownload("dl-1", { libraryFiles: [file] });
      process.env.HARDLINK_PATH = "/nowhere/unplugged";
      await expect(service.delete("dl-1", { scope: "all" })).rejects.toThrow(/not connected/);
      expect(await row("dl-1")).toBeDefined();
      expect(destroyLocalTorrentFiles).not.toHaveBeenCalled();
    });
  });

  it("delete changes nothing while the server is unavailable", async () => {
    isAvailable.mockResolvedValue(false);
    seedDownload("dl-1", { remoteFiles: [{ path: "movies/X/a.mkv", size: 10 }] });
    await expect(service.delete("dl-1", { scope: "all" })).rejects.toThrow(/unavailable/);
    expect(await row("dl-1")).toBeDefined();
    expect(destroyLocalTorrentFiles).not.toHaveBeenCalled();
  });

  it("delete of the server copy keeps the download and its library files", async () => {
    await withLibrary(async (file) => {
      seedDownload("dl-1", { libraryFiles: [file], remoteFiles: [{ path: "movies/X/a.mkv", size: 10 }] });
      await service.delete("dl-1", { scope: "remote" });
      expect(removeFiles).toHaveBeenCalledWith(["movies/X/a.mkv"]);
      expect(await row("dl-1")).toMatchObject({ remoteFiles: null, libraryFiles: [file] });
      await expect(fs.access(file.path)).resolves.toBeUndefined();
    });
  });

  it("delete of the local copy keeps the server one", async () => {
    await withLibrary(async (file) => {
      seedDownload("dl-1", { libraryFiles: [file], remoteFiles: [{ path: "movies/X/a.mkv", size: 10 }] });
      await service.delete("dl-1", { scope: "torrent" });
      expect(removeFiles).not.toHaveBeenCalled();
      expect(await row("dl-1")).toMatchObject({ torrent: null, libraryFiles: null });
      await expect(fs.access(file.path)).rejects.toThrow();
    });
  });

  it("batchDelete skips foreign downloads for members", async () => {
    seedTestUser(testDbRef.current, {
      id: "user-2",
      username: "other",
      role: "member",
      createdAt: new Date(),
    });
    seedDownload("mine");
    testDbRef.current
      .insert(download)
      .values({
        id: "theirs",
        userId: "user-2",
        torrent: sampleTorrent({ name: "Other", done: true }),
        createdAt: new Date(),
      })
      .run();

    await expect(service.batchDelete(["mine", "theirs"], { dbOnly: false })).resolves.toEqual({
      deleted: 1,
      skipped: 1,
    });
  });

  it("pause delegates to webtorrent service", async () => {
    seedDownload("dl-1");
    await expect(service.pause("dl-1")).resolves.toEqual({ success: true });
    expect(pauseTorrent).toHaveBeenCalled();
  });
});
