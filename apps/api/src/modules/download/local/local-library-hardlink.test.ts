import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";

const { findMedia, findDownload, updateDownload, listDownloads, getActiveTorrent } = vi.hoisted(() => ({
  findMedia: vi.fn(),
  findDownload: vi.fn(),
  updateDownload: vi.fn(),
  listDownloads: vi.fn(),
  getActiveTorrent: vi.fn(),
}));

vi.mock("@/modules/download/download.repository", () => ({
  downloadRepository: { find: findDownload, update: updateDownload, listAll: listDownloads },
}));
vi.mock("@/modules/media/media.repository", () => ({ mediaRepository: { find: findMedia } }));
vi.mock("../webtorrent/webtorrent-manager", () => ({ torrentClient: { getActiveTorrent } }));
vi.mock("@/shared/helpers/logger.helper", () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() },
}));

const {
  copyToLibrary,
  releaseDownloadSource,
  removeLibraryFiles,
  reconcileLibrary,
  resolveLibraryBase,
  isUnsafeRelativePath,
} = await import("./local-library-hardlink");

describe("local library", () => {
  let tmpRoot: string;
  let downloads: string;
  let library: string;
  let row: Record<string, unknown>;
  let prev: Record<string, string | undefined>;

  const exists = (file: string) =>
    fs.stat(file).then(
      () => true,
      () => false,
    );

  async function download(files: string[], folder = "Dune (2021)"): Promise<string> {
    const staging = path.join(downloads, folder);
    await fs.mkdir(staging, { recursive: true });
    for (const file of files) {
      await fs.mkdir(path.dirname(path.join(staging, file)), { recursive: true });
      await fs.writeFile(path.join(staging, file), file);
    }
    row.torrent = {
      name: folder,
      path: staging,
      done: true,
      files: files.map((file) => ({ name: path.basename(file), path: file })),
    };
    return staging;
  }

  beforeEach(async () => {
    tmpRoot = await fs.mkdtemp(path.join(os.tmpdir(), "seedarr-lib-"));
    downloads = path.join(tmpRoot, "downloads");
    library = path.join(tmpRoot, "library");
    await fs.mkdir(downloads);
    await fs.mkdir(library);
    prev = {
      HARDLINK_PATH: process.env.HARDLINK_PATH,
      HARDLINK_MOVIE_PATH: process.env.HARDLINK_MOVIE_PATH,
      HARDLINK_TV_PATH: process.env.HARDLINK_TV_PATH,
      DOWNLOADS_PATH: process.env.DOWNLOADS_PATH,
    };
    delete process.env.HARDLINK_MOVIE_PATH;
    delete process.env.HARDLINK_TV_PATH;
    process.env.HARDLINK_PATH = library;
    process.env.DOWNLOADS_PATH = downloads;

    row = { id: "dl-1", mediaId: 42, libraryFiles: null };
    findDownload.mockReset().mockImplementation(async () => row);
    listDownloads.mockReset().mockImplementation(async () => [row]);
    updateDownload.mockReset().mockImplementation(async (_id: string, set: object) => Object.assign(row, set));
    findMedia.mockReset().mockResolvedValue({ id: 42, type: "movie", title: "Dune", release_date: "2021-01-01" });
    getActiveTorrent.mockReset();
  });

  afterEach(async () => {
    for (const [k, v] of Object.entries(prev)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
    await fs.rm(tmpRoot, { recursive: true, force: true });
  });

  it("resolveLibraryBase: root only → root", () => {
    process.env.HARDLINK_PATH = "/media";
    expect(resolveLibraryBase("movie")).toBe(path.resolve("/media"));
    expect(resolveLibraryBase("tv")).toBe(path.resolve("/media"));
  });

  it("resolveLibraryBase: relative movie under root", () => {
    process.env.HARDLINK_PATH = "/media";
    process.env.HARDLINK_MOVIE_PATH = "movies";
    expect(resolveLibraryBase("movie")).toBe(path.resolve("/media/movies"));
    expect(resolveLibraryBase("tv")).toBe(path.resolve("/media"));
  });

  it("resolveLibraryBase: absolute typed path without root", () => {
    delete process.env.HARDLINK_PATH;
    process.env.HARDLINK_MOVIE_PATH = "/data/movies";
    expect(resolveLibraryBase("movie")).toBe(path.resolve("/data/movies"));
    expect(resolveLibraryBase("tv")).toBeNull();
  });

  it("isUnsafeRelativePath: allows names containing dots", () => {
    for (const p of ["YTSYifyUP... (TOR).txt", "movie..2024.mp4", "Dune/Subs/en..srt", "a/b/c.mkv", "..hidden"]) {
      expect(isUnsafeRelativePath(p)).toBe(false);
    }
  });

  it("isUnsafeRelativePath: rejects traversal, absolute and NUL", () => {
    for (const p of ["", "..", "../outside", "a/../../outside", "a/..", "a\\..\\b", "/etc/passwd", "a\0b.mkv"]) {
      expect(isUnsafeRelativePath(p)).toBe(true);
    }
  });

  it("places videos, subtitles and subfolders in the library", async () => {
    await download(["Movie.mkv", "Subs/en..srt"]);
    await fs.writeFile(path.join(downloads, "Dune (2021)", "Movie.fr.srt"), "sidecar");

    await copyToLibrary("dl-1");

    const target = path.join(library, "Dune (2021)");
    expect((row.libraryFiles as { path: string }[]).map((file) => file.path).sort()).toEqual(
      ["Movie.fr.srt", "Movie.mkv", "Subs/en..srt"].map((f) => path.join(target, f)),
    );
    expect(await fs.readFile(path.join(target, "Movie.fr.srt"), "utf8")).toBe("sidecar");
  });

  it("places only the episode files of this download", async () => {
    const staging = await download(["Show.S01E02.mkv"], "Show (2020)");
    await fs.writeFile(path.join(staging, "Show.S01E01.mkv"), "ep1");
    findMedia.mockResolvedValue({ id: 42, type: "tv", title: "Show", release_date: "2020-01-01" });

    await copyToLibrary("dl-1");

    expect(await fs.readdir(path.join(library, "Show (2020)"))).toEqual(["Show.S01E02.mkv"]);
  });

  it("copies when the disk refuses hardlinks, without leaving a partial file", async () => {
    await download(["Movie.mkv"]);
    const link = vi.spyOn(fs, "link").mockRejectedValueOnce(Object.assign(new Error("no link"), { code: "ENOTSUP" }));

    await copyToLibrary("dl-1");

    expect(await fs.readdir(path.join(library, "Dune (2021)"))).toEqual(["Movie.mkv"]);
    link.mockRestore();
  });

  it("releases the downloads copy only once seeding is over", async () => {
    const staging = await download(["Movie.mkv"]);
    await copyToLibrary("dl-1");

    getActiveTorrent.mockReturnValue({});
    await releaseDownloadSource("dl-1");
    expect(await exists(path.join(staging, "Movie.mkv"))).toBe(true);

    getActiveTorrent.mockReturnValue(undefined);
    await releaseDownloadSource("dl-1");
    expect(await exists(staging)).toBe(false);
    expect(await exists(path.join(library, "Dune (2021)", "Movie.mkv"))).toBe(true);
  });

  it("waits for an unplugged disk, then places and releases", async () => {
    const staging = await download(["Movie.mkv"]);
    await fs.rm(library, { recursive: true });

    await reconcileLibrary();
    expect(await exists(library)).toBe(false);
    expect(await exists(path.join(staging, "Movie.mkv"))).toBe(true);

    row.libraryFiles = [];
    await fs.mkdir(library);
    await reconcileLibrary();
    expect(await exists(path.join(library, "Dune (2021)", "Movie.mkv"))).toBe(true);
    expect(await exists(staging)).toBe(false);
  });

  it("keeps the downloads copy when the library copy is incomplete", async () => {
    const staging = await download(["Movie.mkv"]);
    await copyToLibrary("dl-1");
    const copy = path.join(library, "Dune (2021)", "Movie.mkv");
    await fs.rm(copy);
    await fs.writeFile(copy, "x");

    await releaseDownloadSource("dl-1");

    expect(await exists(path.join(staging, "Movie.mkv"))).toBe(true);
  });

  it("never deletes the only copy when the library is the downloads folder", async () => {
    process.env.HARDLINK_PATH = downloads;
    const staging = await download(["Movie.mkv"]);

    await copyToLibrary("dl-1");
    await releaseDownloadSource("dl-1");

    expect(await fs.readFile(path.join(staging, "Movie.mkv"), "utf8")).toBe("Movie.mkv");
  });

  it("leaves downloads from before this feature alone", async () => {
    const staging = await download(["Movie.mkv"]);

    await reconcileLibrary();

    expect(await exists(path.join(staging, "Movie.mkv"))).toBe(true);
    expect(await fs.readdir(library)).toEqual([]);
  });

  it("removes the library files, their subtitles and empty folders", async () => {
    await download(["Movie.mkv"]);
    await copyToLibrary("dl-1");
    await fs.writeFile(path.join(library, "Dune (2021)", "Movie.en.srt"), "added later");

    await removeLibraryFiles(row as never);

    expect(await fs.readdir(library)).toEqual([]);
  });
});
