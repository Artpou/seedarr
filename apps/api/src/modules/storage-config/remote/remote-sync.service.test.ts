import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { download } from "@/modules/download/download.schema";
import { media } from "@/modules/media/media.schema";
import { module } from "@/modules/module/module.schema";
import { createTestDb, sampleTorrent, seedTestUser, testDbRef } from "@/tests/test.helper";

const {
  getTmdbApiKey,
  listDirectories,
  listFiles,
  ensureDirectory,
  moveFile,
  syncPathExists,
  fetchTmdbById,
  fetchTmdbByImdbId,
  searchTmdbByTitle,
  tmdbItemToMediaInsert,
} = vi.hoisted(() => ({
  getTmdbApiKey: vi.fn(),
  listDirectories: vi.fn(),
  listFiles: vi.fn(),
  ensureDirectory: vi.fn(),
  moveFile: vi.fn(),
  syncPathExists: vi.fn(),
  fetchTmdbById: vi.fn(),
  fetchTmdbByImdbId: vi.fn(),
  searchTmdbByTitle: vi.fn(),
  tmdbItemToMediaInsert: vi.fn(),
}));

vi.mock("@/modules/tmdb/tmdb-key.query", () => ({
  getTmdbApiKey,
}));

const syncRoots = {
  moviePath: "movies",
  tvPath: "tv",
  storageModuleId: null,
  local: false,
};

const getSyncRoots = vi.fn().mockResolvedValue(syncRoots);

vi.mock("./remote-storage.service", () => ({
  remoteStorageService: {
    getSyncRoots,
    normalizeSyncRoot: (_roots: unknown, basePath: string) => basePath.replace(/\/+$/, ""),
    joinSyncPath: (_roots: unknown, base: string, name: string) => `${base}/${name}`,
    resolveOrganizedPath: (_roots: unknown, _base: string, organized: string) => organized,
    listSyncChildren: (_roots: unknown, base: string) => listDirectories(base),
    syncPathExists: (_roots: unknown, location: string) => syncPathExists(location),
    organizeSyncFile: async (_roots: unknown, from: string, targetDir: string, fileName: string) => {
      await ensureDirectory(targetDir);
      await moveFile(from, `${targetDir}/${fileName}`);
    },
    sumSyncVideoBytes: vi.fn().mockResolvedValue(12),
    listDirectories,
    listFiles,
    ensureDirectory,
    moveFile,
  },
}));

vi.mock("@/modules/tmdb/tmdb-resolve.helper", () => ({
  fetchTmdbById,
  fetchTmdbByImdbId,
  searchTmdbByTitle,
  sleep: vi.fn().mockResolvedValue(undefined),
  tmdbItemToMediaInsert,
}));

const { runManualSync, runRemoteSync } = await import("./remote-sync.service");

describe("remote-sync.service", () => {
  const user = { id: "user-1", username: "u", role: "admin" as const, createdAt: new Date() };

  beforeEach(() => {
    testDbRef.current = createTestDb();
    seedTestUser(testDbRef.current, user);
    getTmdbApiKey.mockReset().mockResolvedValue("tmdb-key");
    listDirectories.mockReset().mockResolvedValue([]);
    listFiles.mockReset().mockResolvedValue([{ name: "a.mkv", path: "a.mkv", length: 12 }]);
    ensureDirectory.mockReset().mockResolvedValue(undefined);
    moveFile.mockReset().mockResolvedValue(undefined);
    syncPathExists.mockReset().mockResolvedValue(true);
    fetchTmdbById.mockReset();
    fetchTmdbByImdbId.mockReset();
    searchTmdbByTitle.mockReset();
    tmdbItemToMediaInsert.mockReset().mockImplementation((item: { id: number; title?: string }, type: string) => ({
      id: item.id,
      type,
      title: item.title ?? "Title",
      imdbId: "tt0000001",
    }));
    getSyncRoots.mockReset().mockResolvedValue(syncRoots);
  });

  function seedStorage(enabled = true) {
    testDbRef.current
      .insert(module)
      .values({
        id: "cfg",
        type: "ftp",
        category: "storage",
        enabled,
        config: {
          host: "nas",
          port: 21,
          secure: false,
          moviePath: "movies",
          tvPath: "tv",
          autoTransfer: false,
          deleteLocalAfterTransfer: false,
        },
        updatedAt: new Date(),
      })
      .run();
  }

  it("runRemoteSync requires TMDB key", async () => {
    getTmdbApiKey.mockResolvedValue(null);
    await expect(runRemoteSync(user.id)).rejects.toThrow(/TMDB API key/);
  });

  it("runRemoteSync syncs directories matched by {tmdb-id}", async () => {
    seedStorage(true);
    listDirectories.mockImplementation(async (base: string) => {
      if (base === "movies") {
        return [{ name: "Dune {tmdb-123}", path: "Dune {tmdb-123}", type: "directory" }];
      }
      return [];
    });
    fetchTmdbById.mockResolvedValue({
      id: 123,
      title: "Dune",
      release_date: "2021-01-01",
    });

    const result = await runRemoteSync(user.id);
    expect(result.synced).toBe(1);
    expect(result.errors).toEqual([]);

    const dl = await testDbRef.current.query.download.findFirst();
    expect(dl?.remoteLocation).toContain("Dune");
    expect(dl?.mediaId).toBe(123);
  });

  it("runRemoteSync skips already imported remote locations", async () => {
    seedStorage(true);
    testDbRef.current.insert(media).values({ id: 1, type: "movie", title: "Old", imdbId: "tt1" }).run();
    testDbRef.current
      .insert(download)
      .values({
        id: "dl-existing",
        userId: user.id,
        mediaId: 1,
        remoteLocation: "movies/Dune {tmdb-123}",
        torrent: null,
        createdAt: new Date(),
      })
      .run();

    listDirectories.mockImplementation(async (base: string) => {
      if (base === "movies") {
        return [{ name: "Dune {tmdb-123}", path: "Dune {tmdb-123}", type: "directory" }];
      }
      return [];
    });
    fetchTmdbById.mockResolvedValue({ id: 123, title: "Dune", release_date: "2021-01-01" });

    const result = await runRemoteSync(user.id);
    expect(result.skipped).toBeGreaterThanOrEqual(1);
    expect(result.synced).toBe(0);
  });

  it("runRemoteSync skips when download already owns the same absolute local folder", async () => {
    const localRoot = "/library/downloads";
    getSyncRoots.mockResolvedValue({
      moviePath: localRoot,
      tvPath: localRoot,
      storageModuleId: null,
      local: true,
    });
    testDbRef.current.insert(media).values({ id: 980431, type: "movie", title: "Aang", imdbId: "tt1" }).run();
    const folder = `${localRoot}/Avatar Aang The Last Airbender (2026)`;
    testDbRef.current
      .insert(download)
      .values({
        id: "dl-aang",
        userId: user.id,
        mediaId: 980431,
        origin: "remote-sync",
        remoteLocation: folder,
        torrent: null,
        createdAt: new Date(),
      })
      .run();

    listDirectories.mockImplementation(async (base: string) => {
      if (base === localRoot) {
        return [{ name: "Avatar Aang The Last Airbender (2026)", path: folder, type: "directory" }];
      }
      return [];
    });
    syncPathExists.mockResolvedValue(true);

    const result = await runRemoteSync(user.id);
    expect(result).toMatchObject({ synced: 0, skipped: 1, errors: [] });

    const rows = await testDbRef.current.query.download.findMany();
    expect(rows).toHaveLength(1);
    expect(rows[0]?.id).toBe("dl-aang");
  });

  it("runRemoteSync links nested Title (year) folders when torrent has no remoteLocation", async () => {
    // Hardlink layout: Movies/Dune (2021)/file.mkv — download exists from torrent but library path not linked yet.
    getSyncRoots.mockResolvedValue({
      moviePath: "/library/Movies",
      tvPath: "/library/Series",
      storageModuleId: null,
      local: true,
    });
    testDbRef.current.insert(media).values({ id: 123, type: "movie", title: "Dune", imdbId: "tt1160419" }).run();
    testDbRef.current
      .insert(download)
      .values({
        id: "dl-torrent",
        userId: user.id,
        mediaId: 123,
        remoteLocation: null,
        torrent: sampleTorrent({ name: "Dune.2021.1080p", done: true }),
        createdAt: new Date(),
      })
      .run();

    listDirectories.mockImplementation(async (base: string) => {
      if (base === "/library/Movies") {
        return [{ name: "Dune (2021)", path: "/library/Movies/Dune (2021)", type: "directory" }];
      }
      return [];
    });
    searchTmdbByTitle.mockResolvedValue({
      id: 123,
      title: "Dune",
      release_date: "2021-01-01",
    });

    const result = await runRemoteSync(user.id);
    expect(result.synced).toBe(1);
    expect(result.skipped).toBe(0);
    expect(result.errors).toEqual([]);

    const dl = await testDbRef.current.query.download.findFirst({ where: eq(download.id, "dl-torrent") });
    expect(dl?.remoteLocation).toBe("/library/Movies/Dune (2021)");
  });

  it("runManualSync creates download for TMDB media", async () => {
    fetchTmdbById.mockResolvedValue({ id: 55, title: "Manual Film", release_date: "2020-01-01" });

    await expect(
      runManualSync(user.id, { mediaId: 55, type: "movie", remotePath: "movies/Manual.mkv" }),
    ).resolves.toEqual({ success: true });

    const row = await testDbRef.current.query.download.findFirst({ where: eq(download.mediaId, 55) });
    expect(row?.mediaId).toBe(55);
    expect(row?.remoteLocation).toBe("movies/Manual Film (2020)");
    expect(moveFile).toHaveBeenCalled();
  });

  it("runManualSync links an existing torrent instead of creating a second row", async () => {
    fetchTmdbById.mockResolvedValue({ id: 10378, title: "Big Buck Bunny", release_date: "2008-05-20" });
    testDbRef.current
      .insert(media)
      .values({ id: 10378, type: "movie", title: "Big Buck Bunny", imdbId: "tt1254207" })
      .run();
    testDbRef.current
      .insert(download)
      .values({
        id: "dl-torrent",
        userId: user.id,
        mediaId: 10378,
        remoteLocation: null,
        torrent: sampleTorrent({ name: "bbb_sunflower_1080p_30fps_normal", done: true }),
        createdAt: new Date(),
      })
      .run();

    await runManualSync(user.id, {
      mediaId: 10378,
      type: "movie",
      remotePath: "/downloads/bbb_sunflower_1080p_30fps_normal",
    });

    const rows = await testDbRef.current.query.download.findMany();
    expect(rows).toHaveLength(1);
    expect(rows[0]?.id).toBe("dl-torrent");
    expect(rows[0]?.remoteLocation).toBe("/downloads/bbb_sunflower_1080p_30fps_normal");
  });

  it("runRemoteSync does not attach a Show (year) folder to episode downloads", async () => {
    getSyncRoots.mockResolvedValue({
      moviePath: "/library/Movies",
      tvPath: "/library/Series",
      storageModuleId: null,
      local: true,
    });
    testDbRef.current.insert(media).values({ id: 1396, type: "tv", title: "Show", imdbId: "tt1396" }).run();
    testDbRef.current
      .insert(download)
      .values({
        id: "dl-e1",
        userId: user.id,
        mediaId: 1396,
        remoteLocation: null,
        torrent: sampleTorrent({
          name: "Show (2020)",
          done: true,
          files: [{ name: "Show.S01E01.mkv", path: "Show.S01E01.mkv", length: 3, downloaded: 3, progress: 1 }],
        }),
        createdAt: new Date(),
      })
      .run();

    listDirectories.mockImplementation(async (base: string) => {
      if (base === "/library/Series") {
        return [{ name: "Show (2020)", path: "/library/Series/Show (2020)", type: "directory" }];
      }
      return [];
    });
    searchTmdbByTitle.mockResolvedValue({ id: 1396, name: "Show", first_air_date: "2020-01-01" });
    fetchTmdbById.mockResolvedValue({ id: 1396, name: "Show", first_air_date: "2020-01-01" });

    await runRemoteSync(user.id);

    const episodeOne = await testDbRef.current.query.download.findFirst({ where: eq(download.id, "dl-e1") });
    expect(episodeOne?.remoteLocation).toBeNull();
    expect(await testDbRef.current.query.download.findMany()).toHaveLength(1);
  });

  it("runRemoteSync does not insert a second movie row when the film is already linked", async () => {
    getSyncRoots.mockResolvedValue({
      moviePath: "/library/Movies",
      tvPath: "/library/Series",
      storageModuleId: null,
      local: true,
    });
    testDbRef.current.insert(media).values({ id: 123, type: "movie", title: "Dune", imdbId: "tt1160419" }).run();
    testDbRef.current
      .insert(download)
      .values({
        id: "dl-dune",
        userId: user.id,
        mediaId: 123,
        remoteLocation: "/library/Movies/Dune.2021.1080p",
        torrent: sampleTorrent({ name: "Dune.2021.1080p", done: true }),
        createdAt: new Date(),
      })
      .run();

    listDirectories.mockImplementation(async (base: string) => {
      if (base === "/library/Movies") {
        return [{ name: "Dune (2021)", path: "/library/Movies/Dune (2021)", type: "directory" }];
      }
      return [];
    });
    searchTmdbByTitle.mockResolvedValue({ id: 123, title: "Dune", release_date: "2021-01-01" });

    const result = await runRemoteSync(user.id);
    expect(result.skipped).toBe(1);

    const rows = await testDbRef.current.query.download.findMany();
    expect(rows).toHaveLength(1);
    expect(rows[0]?.id).toBe("dl-dune");
  });

  it("runRemoteSync does not attach a TV episode path to another episode download", async () => {
    getSyncRoots.mockResolvedValue({
      moviePath: "/library/Movies",
      tvPath: "/library/Series",
      storageModuleId: null,
      local: true,
    });
    testDbRef.current.insert(media).values({ id: 1396, type: "tv", title: "Show", imdbId: "tt1396" }).run();
    testDbRef.current
      .insert(download)
      .values({
        id: "dl-e1",
        userId: user.id,
        mediaId: 1396,
        remoteLocation: null,
        torrent: sampleTorrent({ name: "Show.S01E01.mkv", done: true }),
        createdAt: new Date(),
      })
      .run();

    listDirectories.mockImplementation(async (base: string) => {
      if (base === "/library/Series") {
        return [{ name: "Show.S01E02.mkv", path: "/library/Series/Show.S01E02.mkv", type: "file" }];
      }
      return [];
    });
    searchTmdbByTitle.mockResolvedValue({ id: 1396, name: "Show", first_air_date: "2008-01-20" });
    fetchTmdbById.mockResolvedValue({ id: 1396, name: "Show", first_air_date: "2008-01-20" });

    await runRemoteSync(user.id);

    const episodeOne = await testDbRef.current.query.download.findFirst({ where: eq(download.id, "dl-e1") });
    expect(episodeOne?.remoteLocation).toBeNull();
    const rows = await testDbRef.current.query.download.findMany();
    expect(rows).toHaveLength(2);
  });

  it("runRemoteSync imports a remake even when the same title is already in the library", async () => {
    getSyncRoots.mockResolvedValue({
      moviePath: "/library/Movies",
      tvPath: "/library/Series",
      storageModuleId: null,
      local: true,
    });
    testDbRef.current.insert(media).values({ id: 1, type: "movie", title: "Dune", imdbId: "tt1" }).run();
    testDbRef.current
      .insert(download)
      .values({
        id: "dl-old",
        userId: user.id,
        mediaId: 1,
        remoteLocation: "/library/Movies/Dune (1984)",
        torrent: null,
        createdAt: new Date(),
      })
      .run();

    listDirectories.mockImplementation(async (base: string) => {
      if (base === "/library/Movies") {
        return [{ name: "Dune (2021)", path: "/library/Movies/Dune (2021)", type: "directory" }];
      }
      return [];
    });
    searchTmdbByTitle.mockResolvedValue({ id: 438631, title: "Dune", release_date: "2021-01-01" });

    const result = await runRemoteSync(user.id);
    expect(result.synced).toBe(1);

    const rows = await testDbRef.current.query.download.findMany();
    expect(rows).toHaveLength(2);
    expect(rows.some((row) => row.mediaId === 438631)).toBe(true);
  });

  it("runManualSync is idempotent for same remote path", async () => {
    fetchTmdbById.mockResolvedValue({ id: 55, title: "Manual Film", release_date: "2020-01-01" });
    await runManualSync(user.id, { mediaId: 55, type: "movie", remotePath: "movies/Manual.mkv" });
    await runManualSync(user.id, { mediaId: 55, type: "movie", remotePath: "movies/Manual.mkv" });

    const rows = await testDbRef.current.query.download.findMany();
    expect(rows).toHaveLength(1);
  });
  it("runRemoteSync deletes orphan download when remoteLocation path is missing", async () => {
    seedStorage(true);
    testDbRef.current.insert(media).values({ id: 9, type: "movie", title: "Gone", imdbId: "tt9" }).run();
    testDbRef.current
      .insert(download)
      .values({
        id: "dl-orphan",
        userId: user.id,
        mediaId: 9,
        remoteLocation: "movies/Gone (2019)",
        torrent: null,
        createdAt: new Date(),
      })
      .run();

    syncPathExists.mockImplementation(async (location: string) => location !== "movies/Gone (2019)");
    listDirectories.mockResolvedValue([]);

    await runRemoteSync(user.id);

    const row = await testDbRef.current.query.download.findFirst({ where: eq(download.id, "dl-orphan") });
    expect(row).toBeUndefined();
  });

  it("runRemoteSync does not delete torrent download without remoteLocation", async () => {
    getSyncRoots.mockResolvedValue({
      moviePath: "/library/Movies",
      tvPath: "/library/Series",
      storageModuleId: null,
      local: true,
    });
    testDbRef.current.insert(media).values({ id: 42, type: "movie", title: "Active", imdbId: "tt42" }).run();
    testDbRef.current
      .insert(download)
      .values({
        id: "dl-active",
        userId: user.id,
        mediaId: 42,
        remoteLocation: null,
        torrent: sampleTorrent({ name: "Active.2020", done: false, paused: true }),
        createdAt: new Date(),
      })
      .run();

    listDirectories.mockResolvedValue([]);
    syncPathExists.mockResolvedValue(false);

    await runRemoteSync(user.id);

    const row = await testDbRef.current.query.download.findFirst({ where: eq(download.id, "dl-active") });
    expect(row).toBeDefined();
    expect(row?.remoteLocation).toBeNull();
  });

  it("runRemoteSync keeps download when remoteLocation path still exists", async () => {
    seedStorage(true);
    testDbRef.current.insert(media).values({ id: 7, type: "movie", title: "Kept", imdbId: "tt7" }).run();
    testDbRef.current
      .insert(download)
      .values({
        id: "dl-kept",
        userId: user.id,
        mediaId: 7,
        remoteLocation: "movies/Kept (2020)",
        torrent: null,
        createdAt: new Date(),
      })
      .run();

    listDirectories.mockImplementation(async (base: string) => {
      if (base === "movies") {
        return [{ name: "Kept (2020)", path: "Kept (2020)", type: "directory" }];
      }
      return [];
    });
    syncPathExists.mockResolvedValue(true);
    searchTmdbByTitle.mockResolvedValue({ id: 7, title: "Kept", release_date: "2020-01-01" });

    await runRemoteSync(user.id);

    const row = await testDbRef.current.query.download.findFirst({ where: eq(download.id, "dl-kept") });
    expect(row).toBeDefined();
    expect(row?.remoteLocation).toBe("movies/Kept (2020)");
  });
});
