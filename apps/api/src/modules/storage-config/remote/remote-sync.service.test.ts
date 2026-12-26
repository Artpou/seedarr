import { eq } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { download } from "@/modules/download/download.schema";
import { media } from "@/modules/media/media.schema";
import { module } from "@/modules/module/module.schema";
import { createTestDb, sampleTorrent, seedTestUser, testDbRef } from "@/tests/test.helper";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { invalidateStorageConfigCache } from "./remote-storage.service";

const { getTmdbApiKey, fetchTmdbById, searchTmdbByTitle, ftp } = vi.hoisted(() => ({
  getTmdbApiKey: vi.fn(),
  fetchTmdbById: vi.fn(),
  searchTmdbByTitle: vi.fn(),
  ftp: { testConnection: vi.fn(), listDirectories: vi.fn(), listFiles: vi.fn(), remove: vi.fn() },
}));

vi.mock("@/modules/tmdb/tmdb-key.query", () => ({ getTmdbApiKey }));

vi.mock("@/modules/module/module.seed", () => ({
  ensureSystemModules: vi.fn().mockResolvedValue(undefined),
}));

vi.mock("../adapters/ftp.adapter", () => ({
  FtpAdapter: class {
    testConnection = ftp.testConnection;
    listDirectories = ftp.listDirectories;
    listFiles = ftp.listFiles;
    remove = ftp.remove;
  },
}));

vi.mock("@/modules/tmdb/tmdb-resolve.helper", () => ({
  fetchTmdbById,
  fetchTmdbByImdbId: vi.fn(),
  searchTmdbByTitle,
  sleep: vi.fn().mockResolvedValue(undefined),
  tmdbItemToMediaInsert: (item: { id: number; title?: string }, type: "movie" | "tv") => ({
    id: item.id,
    type,
    title: item.title ?? "Title",
    imdbId: `tt${item.id}`,
  }),
}));

const { runManualSync, runRemoteSync } = await import("./remote-sync.service");
const { DownloadService } = await import("@/modules/download/download.service");

describe("remote-sync.service", () => {
  const user = { id: "user-1", username: "u", role: "admin" as const, createdAt: new Date() };
  const ENV = ["DOWNLOADS_PATH", "HARDLINK_PATH", "HARDLINK_MOVIE_PATH", "HARDLINK_TV_PATH"];
  const envBackup: Record<string, string | undefined> = {};
  let root: string;
  let movies: string;
  let shows: string;

  beforeEach(async () => {
    root = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), "seedarr-sync-")));
    for (const key of ENV) envBackup[key] = process.env[key];
    movies = path.join(root, "library", "Movies");
    shows = path.join(root, "library", "Series");
    process.env.DOWNLOADS_PATH = path.join(root, "downloads");
    process.env.HARDLINK_PATH = path.join(root, "library");
    process.env.HARDLINK_MOVIE_PATH = "Movies";
    process.env.HARDLINK_TV_PATH = "Series";
    await fs.mkdir(movies, { recursive: true });
    await fs.mkdir(shows, { recursive: true });

    testDbRef.current = createTestDb();
    seedTestUser(testDbRef.current, user);
    invalidateStorageConfigCache();
    getTmdbApiKey.mockReset().mockResolvedValue("tmdb-key");
    fetchTmdbById.mockReset();
    searchTmdbByTitle.mockReset();
    ftp.testConnection.mockReset().mockResolvedValue({ success: true });
    ftp.listDirectories.mockReset().mockResolvedValue([]);
    ftp.listFiles.mockReset().mockResolvedValue([]);
    ftp.remove.mockReset();
  });

  afterEach(async () => {
    for (const [key, value] of Object.entries(envBackup)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
    await fs.rm(root, { recursive: true, force: true });
  });

  async function addFile(filePath: string, content = "video") {
    await fs.mkdir(path.dirname(filePath), { recursive: true });
    await fs.writeFile(filePath, content);
    return { path: filePath, size: content.length };
  }

  function seedDownload(mediaId: number, type: "movie" | "tv", values: Partial<typeof download.$inferInsert>) {
    testDbRef.current
      .insert(media)
      .values({ id: mediaId, type, title: "Title", imdbId: `tt${mediaId}` })
      .onConflictDoNothing()
      .run();
    testDbRef.current
      .insert(download)
      .values({ id: `dl-${mediaId}`, userId: user.id, mediaId, ...values })
      .run();
  }

  const rows = () => testDbRef.current.select().from(download).all();

  it("requires a TMDB key", async () => {
    getTmdbApiKey.mockResolvedValue(null);
    await expect(runRemoteSync(user.id)).rejects.toThrow(/TMDB API key/);
  });

  it("imports a film added by hand, once", async () => {
    const film = await addFile(path.join(movies, "Dune (2021)", "Dune.mkv"));
    const subtitle = await addFile(path.join(movies, "Dune (2021)", "Dune.fr.srt"), "sub");
    searchTmdbByTitle.mockResolvedValue({ id: 123, title: "Dune", release_date: "2021-01-01" });

    await expect(runRemoteSync(user.id)).resolves.toMatchObject({ synced: 1, errors: [] });
    await expect(runRemoteSync(user.id)).resolves.toMatchObject({ synced: 0, skipped: 1 });

    expect(rows()).toHaveLength(1);
    expect(rows()[0]?.libraryFiles).toEqual(expect.arrayContaining([film, subtitle]));
  });

  it("moves a loose video and its subtitle into the Title (year) folder", async () => {
    await addFile(path.join(movies, "Dune.mkv"));
    await addFile(path.join(movies, "Dune.fr.srt"), "sub");
    searchTmdbByTitle.mockResolvedValue({ id: 123, title: "Dune", release_date: "2021-01-01" });

    await runRemoteSync(user.id);

    const moved = path.join(movies, "Dune (2021)", "Dune.mkv");
    await expect(fs.readFile(moved, "utf8")).resolves.toBe("video");
    expect(rows()[0]?.libraryFiles?.map((file) => file.path)).toEqual([
      moved,
      path.join(movies, "Dune (2021)", "Dune.fr.srt"),
    ]);
  });

  it("links the library copy to the download that already has the film", async () => {
    const film = await addFile(path.join(movies, "Dune (2021)", "Dune.mkv"));
    seedDownload(123, "movie", { torrent: sampleTorrent({ name: "Dune.2021", done: true }) });
    searchTmdbByTitle.mockResolvedValue({ id: 123, title: "Dune", release_date: "2021-01-01" });

    await runRemoteSync(user.id);

    expect(rows()).toHaveLength(1);
    expect(rows()[0]?.libraryFiles).toEqual([film]);
  });

  it("imports a new episode next to the download of another one", async () => {
    await addFile(path.join(shows, "Show (2020)", "Show.S01E02.mkv"));
    seedDownload(1396, "tv", {
      torrent: sampleTorrent({
        name: "Show.S01E01",
        done: true,
        files: [{ name: "Show.S01E01.mkv", path: "Show.S01E01.mkv", length: 3, downloaded: 3, progress: 1 }],
      }),
    });
    searchTmdbByTitle.mockResolvedValue({ id: 1396, title: "Show", first_air_date: "2020-01-01" });

    await runRemoteSync(user.id);

    expect(rows()).toHaveLength(2);
    expect(rows().find((row) => row.id === "dl-1396")?.libraryFiles).toBeNull();
  });

  it("creates one download per episode, and deleting one keeps the others", async () => {
    const first = await addFile(path.join(shows, "Show (2020)", "Show.S01E01.mkv"), "longer episode one");
    const second = await addFile(path.join(shows, "Show (2020)", "Show.S01E02.mkv"), "two");
    searchTmdbByTitle.mockResolvedValue({ id: 1396, title: "Show", first_air_date: "2020-01-01" });

    await runRemoteSync(user.id);
    await runRemoteSync(user.id);

    expect(rows().map((row) => row.libraryFiles)).toEqual(expect.arrayContaining([[first], [second]]));
    expect(rows()).toHaveLength(2);

    const secondRow = rows().find((row) => row.libraryFiles?.[0]?.path === second.path);
    await new DownloadService(user as never).delete(secondRow?.id ?? "", { scope: "all" });

    await expect(fs.access(second.path)).rejects.toThrow();
    await expect(fs.access(first.path)).resolves.toBeUndefined();
    expect(rows().map((row) => row.libraryFiles)).toEqual([[first]]);
  });

  it("keeps a film it cannot read", async () => {
    const film = await addFile(path.join(movies, "Locked", "Locked.mkv"));
    seedDownload(8, "movie", { libraryFiles: [film] });

    await fs.chmod(path.dirname(film.path), 0o000);
    try {
      await runRemoteSync(user.id);
    } finally {
      await fs.chmod(path.dirname(film.path), 0o755);
    }

    expect(rows()[0]?.libraryFiles).toEqual([film]);
  });

  it("keeps a film when the disk is unplugged during the scan", async () => {
    const film = await addFile(path.join(movies, "Dune", "Dune.mkv"));
    seedDownload(9, "movie", { libraryFiles: [film] });
    const stat = fs.stat;
    // The disk goes away between the reachability check and the look at the file.
    const spy = vi.spyOn(fs, "stat").mockImplementation((async (target: string) => {
      if (target === film.path) await fs.rename(path.join(root, "library"), path.join(root, "unplugged"));
      return stat(target);
    }) as typeof fs.stat);

    try {
      await runRemoteSync(user.id);
    } finally {
      spy.mockRestore();
    }

    expect(rows()[0]?.libraryFiles).toEqual([film]);
  });

  it("forgets a film deleted by hand, without touching the disk, and nothing while the disk is away", async () => {
    seedDownload(7, "movie", { libraryFiles: [{ path: path.join(movies, "Gone", "Gone.mkv"), size: 5 }] });
    const kept = await addFile(path.join(movies, "Gone", "notes.txt"));

    process.env.HARDLINK_PATH = path.join(root, "unplugged");
    await expect(runRemoteSync(user.id)).rejects.toThrow(/not connected/);
    expect(rows()).toHaveLength(1);

    process.env.HARDLINK_PATH = path.join(root, "library");
    await runRemoteSync(user.id);
    expect(rows()).toHaveLength(0);
    await expect(fs.readFile(kept.path, "utf8")).resolves.toBe("video");
  });

  it("keeps a download whose downloads copy is still there", async () => {
    await addFile(path.join(root, "downloads", "Active.mkv"));
    seedDownload(42, "movie", {
      libraryFiles: [{ path: path.join(movies, "Active", "Active.mkv"), size: 5 }],
      torrent: sampleTorrent({
        name: "Active.mkv",
        done: true,
        files: [{ name: "Active.mkv", path: "Active.mkv", length: 5, downloaded: 5, progress: 1 }],
      }),
    });

    await runRemoteSync(user.id);

    expect(rows()).toHaveLength(1);
    expect(rows()[0]?.libraryFiles).toBeNull();
    expect(ftp.remove).not.toHaveBeenCalled();
  });

  it("drops server files that are gone, and keeps them while the server is down", async () => {
    testDbRef.current
      .insert(module)
      .values({
        id: "cfg",
        type: "ftp",
        category: "storage",
        enabled: true,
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
    seedDownload(9, "movie", { remoteFiles: [{ path: "movies/Gone (2019)/Gone.mkv", size: 5 }] });

    ftp.listDirectories.mockRejectedValue(new Error("down"));
    await runRemoteSync(user.id);
    expect(rows()).toHaveLength(1);

    ftp.listDirectories.mockResolvedValue([]);
    await runRemoteSync(user.id);
    expect(rows()).toHaveLength(0);
    expect(ftp.remove).not.toHaveBeenCalled();
  });

  it("links a picked folder to an existing torrent, and stays idempotent", async () => {
    const film = await addFile(path.join(root, "elsewhere", "bbb", "bbb.mkv"));
    seedDownload(10378, "movie", { torrent: sampleTorrent({ name: "bbb", done: true }) });
    fetchTmdbById.mockResolvedValue({ id: 10378, title: "Big Buck Bunny", release_date: "2008-05-20" });
    const input = { mediaId: 10378, type: "movie" as const, remotePath: path.dirname(film.path) };

    await runManualSync(user.id, input);
    await runManualSync(user.id, input);

    expect(rows()).toHaveLength(1);
    const row = testDbRef.current.select().from(download).where(eq(download.id, "dl-10378")).get();
    expect(row?.libraryFiles).toEqual([film]);
  });

  it("rejects a picked path without video", async () => {
    await addFile(path.join(root, "elsewhere", "notes.txt"));
    fetchTmdbById.mockResolvedValue({ id: 55, title: "Film", release_date: "2020-01-01" });

    await expect(
      runManualSync(user.id, { mediaId: 55, type: "movie", remotePath: path.join(root, "elsewhere") }),
    ).rejects.toThrow(/No video file/);
    expect(rows()).toHaveLength(0);
  });
});
