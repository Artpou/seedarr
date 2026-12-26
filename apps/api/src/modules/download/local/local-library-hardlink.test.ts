import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";

const { findMedia, findDownload } = vi.hoisted(() => ({
  findMedia: vi.fn(),
  findDownload: vi.fn(),
}));

vi.mock("@/modules/download/download.repository", () => ({
  downloadRepository: {
    find: findDownload,
  },
}));

vi.mock("@/modules/media/media.repository", () => ({
  mediaRepository: {
    find: findMedia,
  },
}));

vi.mock("@/shared/helpers/logger.helper", () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() },
}));

const {
  tryLocalLibraryHardlink,
  runLocalLibraryHardlink,
  resolveLibraryBase,
  isHardlinkRemoveSourceEnabled,
  hasHardlinkSuccess,
  clearHardlinkSuccess,
  handleTorrentUnloaded,
  removeHardlinkStaging,
  isUnsafeRelativePath,
} = await import("./local-library-hardlink");

describe("local-library-hardlink", () => {
  let tmpRoot: string;
  let prev: Record<string, string | undefined>;

  beforeEach(async () => {
    tmpRoot = await fs.mkdtemp(path.join(os.tmpdir(), "seedarr-hl-"));
    prev = {
      HARDLINK_PATH: process.env.HARDLINK_PATH,
      HARDLINK_MOVIE_PATH: process.env.HARDLINK_MOVIE_PATH,
      HARDLINK_TV_PATH: process.env.HARDLINK_TV_PATH,
      HARDLINK_REMOVE_SOURCE: process.env.HARDLINK_REMOVE_SOURCE,
      DOWNLOADS_PATH: process.env.DOWNLOADS_PATH,
    };
    delete process.env.HARDLINK_MOVIE_PATH;
    delete process.env.HARDLINK_TV_PATH;
    delete process.env.HARDLINK_PATH;
    delete process.env.HARDLINK_REMOVE_SOURCE;
    clearHardlinkSuccess("dl-1");
    process.env.DOWNLOADS_PATH = tmpRoot;
    findDownload.mockReset().mockResolvedValue({ mediaId: 42, torrent: { name: "Movie.2021.mkv" } });
    findMedia.mockReset().mockResolvedValue({
      id: 42,
      type: "movie",
      title: "Dune",
      release_date: "2021-01-01",
    });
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
    process.env.HARDLINK_MOVIE_PATH = "/data/movies";
    expect(resolveLibraryBase("movie")).toBe(path.resolve("/data/movies"));
    expect(resolveLibraryBase("tv")).toBeNull();
  });

  it("skips when nothing configured", async () => {
    await expect(tryLocalLibraryHardlink("dl-1", "Movie.2021.mkv")).resolves.toBe(false);
  });

  it("refuses paths containing ..", async () => {
    process.env.HARDLINK_PATH = `${tmpRoot}/lib`;
    process.env.HARDLINK_MOVIE_PATH = "../escape";
    const src = path.join(tmpRoot, "Movie.2021.mkv");
    await fs.writeFile(src, "x");
    await expect(tryLocalLibraryHardlink("dl-1", "Movie.2021.mkv")).rejects.toThrow(/Unsafe|\.\./i);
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

  it("hardlinks folder with YTS-style filenames containing ...", async () => {
    const lib = path.join(tmpRoot, "library");
    process.env.HARDLINK_PATH = lib;
    const folder = path.join(tmpRoot, "Dune Part Two (2024) [1080p] [WEBRip] [YTS.MX]");
    await fs.mkdir(path.join(folder, "Subs"), { recursive: true });
    await fs.writeFile(path.join(folder, "Dune.mp4"), "video");
    await fs.writeFile(path.join(folder, "YTSYifyUP... (TOR).txt"), "txt");
    await fs.writeFile(path.join(folder, "Subs", "en..srt"), "srt");
    findDownload.mockResolvedValue({ mediaId: 42, torrent: { name: path.basename(folder) } });
    findMedia.mockResolvedValue({ id: 42, type: "movie", title: "Dune: Part Two", release_date: "2024-03-01" });

    await tryLocalLibraryHardlink("dl-1", path.basename(folder));

    const files = await fs.readdir(lib, { recursive: true });
    expect(files.some((f) => f.endsWith("YTSYifyUP... (TOR).txt"))).toBe(true);
    expect(files.some((f) => f.endsWith("en..srt"))).toBe(true);
    expect(files.some((f) => f.endsWith("Dune.mp4"))).toBe(true);
  });

  it("hardlinks only the TV episode files inside Show (year)", async () => {
    const lib = path.join(tmpRoot, "library");
    process.env.HARDLINK_PATH = lib;
    process.env.HARDLINK_TV_PATH = "tv";
    const showDir = path.join(tmpRoot, "Show (2020)");
    await fs.mkdir(showDir, { recursive: true });
    await fs.writeFile(path.join(showDir, "Show.S01E01.mkv"), "ep1");
    await fs.writeFile(path.join(showDir, "Show.S01E02.mkv"), "ep2");
    findDownload.mockResolvedValue({
      mediaId: 7,
      torrent: {
        name: "Show (2020)",
        path: showDir,
        files: [{ path: "Show.S01E02.mkv", name: "Show.S01E02.mkv" }],
      },
    });
    findMedia.mockResolvedValue({
      id: 7,
      type: "tv",
      title: "Show",
      release_date: "2020-01-01",
    });

    await tryLocalLibraryHardlink("dl-1", "Show (2020)");

    expect(await fs.readFile(path.join(lib, "tv", "Show (2020)", "Show.S01E02.mkv"), "utf8")).toBe("ep2");
    await expect(fs.stat(path.join(lib, "tv", "Show (2020)", "Show.S01E01.mkv"))).rejects.toThrow();
  });

  it("keeps the file when library destination is the source path", async () => {
    process.env.HARDLINK_PATH = tmpRoot;
    const folder = path.join(tmpRoot, "Dune (2021)");
    await fs.mkdir(folder, { recursive: true });
    const src = path.join(folder, "Movie.mkv");
    await fs.writeFile(src, "hello");
    findDownload.mockResolvedValue({
      mediaId: 42,
      torrent: { name: "Dune (2021)", path: folder, files: [{ path: "Movie.mkv", name: "Movie.mkv" }] },
    });

    await tryLocalLibraryHardlink("dl-1", "Dune (2021)");

    expect(await fs.readFile(src, "utf8")).toBe("hello");
  });

  it("does not delete the only copy when library is downloads and REMOVE_SOURCE is on", async () => {
    process.env.HARDLINK_PATH = tmpRoot;
    process.env.HARDLINK_REMOVE_SOURCE = "1";
    const folder = path.join(tmpRoot, "Dune (2021)");
    await fs.mkdir(folder, { recursive: true });
    const src = path.join(folder, "Movie.mkv");
    await fs.writeFile(src, "hello");
    findDownload.mockResolvedValue({
      mediaId: 42,
      torrent: { name: "Dune (2021)", path: folder, files: [{ path: "Movie.mkv", name: "Movie.mkv" }] },
    });

    await runLocalLibraryHardlink("dl-1", "Dune (2021)");
    expect(hasHardlinkSuccess("dl-1")).toBe(false);

    await handleTorrentUnloaded("dl-1", "Dune (2021)");
    expect(await fs.readFile(src, "utf8")).toBe("hello");
  });

  it("hardlinks an unwrapped single-file movie", async () => {
    const lib = path.join(tmpRoot, "library");
    process.env.HARDLINK_PATH = lib;
    await fs.writeFile(path.join(tmpRoot, "Movie.mkv"), "hello");
    findDownload.mockResolvedValue({
      mediaId: 42,
      torrent: { name: "Movie.mkv", path: tmpRoot, files: [{ path: "Movie.mkv" }] },
    });
    findMedia.mockResolvedValue({
      id: 42,
      type: "movie",
      title: "Dune",
      release_date: "2021-01-01",
    });

    await tryLocalLibraryHardlink("dl-1", "Movie.mkv");

    expect(await fs.readFile(path.join(lib, "Dune (2021)", "Movie.mkv"), "utf8")).toBe("hello");
  });

  it("prefers DB folder name over stale .mkv hint after wrap", async () => {
    const lib = path.join(tmpRoot, "library");
    process.env.HARDLINK_PATH = lib;
    const folder = path.join(tmpRoot, "Zootopie");
    await fs.mkdir(folder, { recursive: true });
    await fs.writeFile(path.join(folder, "Zootopie.mkv"), "hello");
    findDownload.mockResolvedValue({ mediaId: 42, torrent: { name: "Zootopie" } });
    findMedia.mockResolvedValue({
      id: 42,
      type: "movie",
      title: "Zootopia",
      release_date: "2016-01-01",
    });

    await tryLocalLibraryHardlink("dl-1", "Zootopie.mkv");

    const dest = path.join(lib, "Zootopia (2016)", "Zootopie.mkv");
    expect(await fs.readFile(dest, "utf8")).toBe("hello");
  });

  it("hardlinks under root when no movie path", async () => {
    const lib = path.join(tmpRoot, "library");
    process.env.HARDLINK_PATH = lib;
    const src = path.join(tmpRoot, "Movie.2021.mkv");
    await fs.writeFile(src, "hello");

    await tryLocalLibraryHardlink("dl-1", "Movie.2021.mkv");

    const dest = path.join(lib, "Dune (2021)", "Movie.2021.mkv");
    expect(await fs.readFile(dest, "utf8")).toBe("hello");
    const [a, b] = await Promise.all([fs.stat(src), fs.stat(dest)]);
    expect(a.ino).toBe(b.ino);
  });

  it("hardlinks under relative movie subdir", async () => {
    const lib = path.join(tmpRoot, "library");
    process.env.HARDLINK_PATH = lib;
    process.env.HARDLINK_MOVIE_PATH = "movies";
    const src = path.join(tmpRoot, "Movie.2021.mkv");
    await fs.writeFile(src, "hello");

    await tryLocalLibraryHardlink("dl-1", "Movie.2021.mkv");

    const dest = path.join(lib, "movies", "Dune (2021)", "Movie.2021.mkv");
    expect(await fs.readFile(dest, "utf8")).toBe("hello");
  });

  it("falls back to copyFile only on EXDEV and returns false", async () => {
    const lib = path.join(tmpRoot, "library");
    process.env.HARDLINK_PATH = lib;
    const src = path.join(tmpRoot, "Movie.2021.mkv");
    await fs.writeFile(src, "copied");

    const linkSpy = vi
      .spyOn(fs, "link")
      .mockRejectedValueOnce(Object.assign(new Error("cross-device"), { code: "EXDEV" }));
    const copySpy = vi.spyOn(fs, "copyFile");

    const result = await tryLocalLibraryHardlink("dl-1", "Movie.2021.mkv");
    expect(result).toBe(false);

    expect(linkSpy).toHaveBeenCalled();
    expect(copySpy).toHaveBeenCalled();
    linkSpy.mockRestore();
    copySpy.mockRestore();
  });

  describe("HARDLINK_REMOVE_SOURCE", () => {
    it("isHardlinkRemoveSourceEnabled: off by default", () => {
      expect(isHardlinkRemoveSourceEnabled()).toBe(false);
      process.env.HARDLINK_REMOVE_SOURCE = "false";
      expect(isHardlinkRemoveSourceEnabled()).toBe(false);
      process.env.HARDLINK_REMOVE_SOURCE = "0";
      expect(isHardlinkRemoveSourceEnabled()).toBe(false);
    });

    it("isHardlinkRemoveSourceEnabled: recognizes true / 1", () => {
      process.env.HARDLINK_REMOVE_SOURCE = "true";
      expect(isHardlinkRemoveSourceEnabled()).toBe(true);
      process.env.HARDLINK_REMOVE_SOURCE = " 1 ";
      expect(isHardlinkRemoveSourceEnabled()).toBe(true);
      process.env.HARDLINK_REMOVE_SOURCE = "TRUE";
      expect(isHardlinkRemoveSourceEnabled()).toBe(true);
    });

    it("off by default: source is kept even after unload", async () => {
      const lib = path.join(tmpRoot, "library");
      process.env.HARDLINK_PATH = lib;
      const src = path.join(tmpRoot, "Movie.2021.mkv");
      await fs.writeFile(src, "content");

      await runLocalLibraryHardlink("dl-1", "Movie.2021.mkv");
      expect(hasHardlinkSuccess("dl-1")).toBe(true);

      // Unload happens
      await handleTorrentUnloaded("dl-1", "Movie.2021.mkv");

      // Source still exists because HARDLINK_REMOVE_SOURCE is off
      expect(await fs.readFile(src, "utf8")).toBe("content");
    });

    it("on + link OK: source kept before unload, deleted after unload", async () => {
      process.env.HARDLINK_REMOVE_SOURCE = "1";
      const lib = path.join(tmpRoot, "library");
      process.env.HARDLINK_PATH = lib;
      const src = path.join(tmpRoot, "Movie.2021.mkv");
      await fs.writeFile(src, "content");

      await runLocalLibraryHardlink("dl-1", "Movie.2021.mkv");
      expect(hasHardlinkSuccess("dl-1")).toBe(true);

      // Option is ON, but unload has NOT happened yet -> source still present
      expect(await fs.readFile(src, "utf8")).toBe("content");

      // Destination in library is present
      const dest = path.join(lib, "Dune (2021)", "Movie.2021.mkv");
      expect(await fs.readFile(dest, "utf8")).toBe("content");

      // Unload triggered
      await handleTorrentUnloaded("dl-1", "Movie.2021.mkv");

      // Source is now removed
      await expect(fs.stat(src)).rejects.toThrow(/ENOENT/);
      // Library destination is still there
      expect(await fs.readFile(dest, "utf8")).toBe("content");
      // Flag cleared
      expect(hasHardlinkSuccess("dl-1")).toBe(false);
    });

    it("on + EXDEV copy fallback: source is KEPT even after unload", async () => {
      process.env.HARDLINK_REMOVE_SOURCE = "true";
      const lib = path.join(tmpRoot, "library");
      process.env.HARDLINK_PATH = lib;
      const src = path.join(tmpRoot, "Movie.2021.mkv");
      await fs.writeFile(src, "copied-content");

      const linkSpy = vi
        .spyOn(fs, "link")
        .mockRejectedValueOnce(Object.assign(new Error("cross-device"), { code: "EXDEV" }));
      const copySpy = vi.spyOn(fs, "copyFile");

      await runLocalLibraryHardlink("dl-1", "Movie.2021.mkv");
      expect(hasHardlinkSuccess("dl-1")).toBe(false);

      // Unload triggered
      await handleTorrentUnloaded("dl-1", "Movie.2021.mkv");

      // Source must be KEPT because it was not a true hardlink
      expect(await fs.readFile(src, "utf8")).toBe("copied-content");

      linkSpy.mockRestore();
      copySpy.mockRestore();
    });

    it("removeHardlinkStaging logs warning and does not crash if path fails", async () => {
      findDownload.mockResolvedValueOnce(null);
      await expect(removeHardlinkStaging("dl-missing")).resolves.toBeUndefined();
    });
  });
});
