import { afterEach, describe, expect, it } from "vitest";

import path from "node:path";
import {
  assertWithinDownloads,
  collectDownloadDeletePaths,
  getDownloadFolderName,
  getDownloadsRoot,
  ownedFileRelativePath,
  resolveDownloadStagingPath,
  resolveLocalLibraryPath,
  resolveTorrentStorePath,
  resolveWithinDownloads,
} from "./path.helper";

describe("path helper", () => {
  const originalDownloadsPath = process.env.DOWNLOADS_PATH;

  afterEach(() => {
    if (originalDownloadsPath === undefined) {
      delete process.env.DOWNLOADS_PATH;
    } else {
      process.env.DOWNLOADS_PATH = originalDownloadsPath;
    }
  });

  it("resolves paths within downloads root", () => {
    process.env.DOWNLOADS_PATH = "/downloads";
    expect(resolveWithinDownloads("Movie.2024", "video.mkv")).toBe(
      path.resolve("/downloads", "Movie.2024", "video.mkv"),
    );
  });

  it("rejects path traversal via torrent name", () => {
    process.env.DOWNLOADS_PATH = "/downloads";
    expect(() => resolveWithinDownloads("../../etc", "passwd")).toThrow(/escapes download directory/);
  });

  it("rejects path traversal via file segment", () => {
    process.env.DOWNLOADS_PATH = "/downloads";
    expect(() => resolveWithinDownloads("Movie.2024", "../../../etc/passwd")).toThrow(/escapes download directory/);
  });

  it("assertWithinDownloads accepts the root itself", () => {
    process.env.DOWNLOADS_PATH = "/downloads";
    expect(() => assertWithinDownloads(getDownloadsRoot())).not.toThrow();
  });

  it("getDownloadFolderName prefers torrent name", () => {
    expect(getDownloadFolderName({ torrent: { name: "Movie.2024" }, remoteLocation: "movies/Other" })).toBe(
      "Movie.2024",
    );
  });

  it("getDownloadFolderName falls back to remoteLocation basename", () => {
    expect(getDownloadFolderName({ torrent: null, remoteLocation: "movies/Movie.2024/" })).toBe("Movie.2024");
    expect(getDownloadFolderName({ torrent: { name: "  " }, remoteLocation: "tv/Show.S01" })).toBe("Show.S01");
  });

  it("getDownloadFolderName returns undefined when neither is set", () => {
    expect(getDownloadFolderName({ torrent: null, remoteLocation: null })).toBeUndefined();
    expect(getDownloadFolderName({})).toBeUndefined();
  });

  it("resolveTorrentStorePath keeps ./downloads at the downloads root", () => {
    process.env.DOWNLOADS_PATH = path.resolve("./downloads");
    expect(resolveTorrentStorePath({ torrent: { name: "Movie.mkv", path: "./downloads", files: [] } })).toBe(
      path.resolve("./downloads"),
    );

    process.env.DOWNLOADS_PATH = "/tmp/seedarr-downloads";
    expect(resolveTorrentStorePath({ torrent: { name: "Movie.mkv", path: "./downloads", files: [] } })).toBe(
      "/tmp/seedarr-downloads",
    );
  });

  it("resolveTorrentStorePath uses persisted torrent.path for TV show folder", () => {
    process.env.DOWNLOADS_PATH = "/downloads";
    const showDir = path.join("/downloads", "Breaking Bad (2008)");
    expect(
      resolveTorrentStorePath({
        torrent: { name: "Breaking Bad (2008)", path: showDir, files: [] },
      }),
    ).toBe(showDir);
    expect(resolveTorrentStorePath({ torrent: null })).toBe("/downloads");
  });

  it("resolveDownloadStagingPath resolves TV pack under show folder", () => {
    process.env.DOWNLOADS_PATH = "/downloads";
    const showDir = path.join("/downloads", "Breaking Bad (2008)");
    const pack = "Breaking Bad (2008) Season 1-5 S01-S05";
    expect(
      resolveDownloadStagingPath({
        torrent: {
          name: pack,
          path: showDir,
          files: [{ path: `${pack}/Season 1/S01E01.mkv` }],
        },
      }),
    ).toBe(path.join(showDir, pack));
  });

  it("collectDownloadDeletePaths keeps TV episode files inside the show folder", () => {
    process.env.DOWNLOADS_PATH = "/downloads";
    const showDir = path.join("/downloads", "Breaking Bad (2008)");
    const pack = "Breaking.Bad.S01";
    const paths = collectDownloadDeletePaths({
      torrent: {
        name: "Breaking Bad (2008)",
        path: showDir,
        files: [{ path: `${pack}/S01E01.mkv` }],
      },
    });
    expect(paths).toEqual([path.join(showDir, pack, "S01E01.mkv")]);
    expect(paths).not.toContain(showDir);
  });

  it("ownedFileRelativePath keeps pack subfolders", () => {
    process.env.DOWNLOADS_PATH = "/downloads";
    const showDir = path.join("/downloads", "Breaking Bad (2008)");
    const pack = "Breaking.Bad.S01";
    const download = {
      torrent: {
        name: "Breaking Bad (2008)",
        path: showDir,
        files: [{ path: `${pack}/Season 1/Subs/English.srt` }],
      },
    };
    expect(ownedFileRelativePath(download, path.join(showDir, pack, "Season 1/Subs/English.srt"))).toBe(
      "Season 1/Subs/English.srt",
    );
  });

  it("resolveDownloadStagingPath resolves ./downloads against the downloads root", () => {
    process.env.DOWNLOADS_PATH = path.resolve("./downloads");
    expect(
      resolveDownloadStagingPath({
        torrent: {
          name: "Movie",
          path: "./downloads",
          files: [{ path: "Movie/Movie.mkv" }],
        },
      }),
    ).toBe(path.join(path.resolve("./downloads"), "Movie"));
  });

  it("resolveDownloadStagingPath resolves a movie stored in Title (year)", () => {
    process.env.DOWNLOADS_PATH = "/downloads";
    expect(
      resolveDownloadStagingPath({
        torrent: {
          name: "Dune (2021)",
          path: "/downloads/Dune (2021)",
          files: [{ path: "Dune.mkv" }],
        },
      }),
    ).toBe(path.join("/downloads", "Dune (2021)"));
  });

  it("resolveDownloadStagingPath resolves an unwrapped single-file movie", () => {
    process.env.DOWNLOADS_PATH = "/downloads";
    expect(
      resolveDownloadStagingPath({
        torrent: {
          name: "Movie.mkv",
          path: "/downloads",
          files: [{ path: "Movie.mkv" }],
        },
      }),
    ).toBe(path.join("/downloads", "Movie.mkv"));
  });

  it("resolveDownloadStagingPath resolves flat movie folder", () => {
    process.env.DOWNLOADS_PATH = "/downloads";
    expect(
      resolveDownloadStagingPath({
        torrent: {
          name: "Movie.2024.1080p",
          path: "/downloads",
          files: [{ path: "Movie.2024.1080p/video.mkv" }],
        },
      }),
    ).toBe(path.join("/downloads", "Movie.2024.1080p"));
  });

  it("resolveDownloadStagingPath uses absolute remoteLocation under downloads", () => {
    process.env.DOWNLOADS_PATH = "/downloads";
    const folder = path.join("/downloads", "Avatar Aang The Last Airbender (2026)");
    expect(
      resolveDownloadStagingPath({
        torrent: null,
        remoteLocation: folder,
      }),
    ).toBe(folder);
    expect(resolveLocalLibraryPath(folder)).toBe(folder);
  });
});
