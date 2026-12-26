import { afterEach, describe, expect, it } from "vitest";

import path from "node:path";
import {
  assertWithinDownloads,
  getDownloadsRoot,
  listDownloadOwnedFilePaths,
  ownedFileRelativePath,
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

  it("resolveTorrentStorePath keeps ./downloads at the downloads root", () => {
    process.env.DOWNLOADS_PATH = path.resolve("./downloads");
    expect(resolveTorrentStorePath({ torrent: { path: "./downloads", files: [] } })).toBe(path.resolve("./downloads"));

    process.env.DOWNLOADS_PATH = "/tmp/seedarr-downloads";
    expect(resolveTorrentStorePath({ torrent: { path: "./downloads", files: [] } })).toBe("/tmp/seedarr-downloads");
  });

  it("resolveTorrentStorePath uses persisted torrent.path for TV show folder", () => {
    process.env.DOWNLOADS_PATH = "/downloads";
    const showDir = path.join("/downloads", "Breaking Bad (2008)");
    expect(
      resolveTorrentStorePath({
        torrent: { path: showDir, files: [] },
      }),
    ).toBe(showDir);
    expect(resolveTorrentStorePath({ torrent: null })).toBe("/downloads");
  });

  it("listDownloadOwnedFilePaths only returns the files of the download", () => {
    const show = path.join(getDownloadsRoot(), "Show (2020)");
    expect(listDownloadOwnedFilePaths({ torrent: { path: show, files: [{ path: "Show.S01E02.mkv" }] } })).toEqual([
      path.join(show, "Show.S01E02.mkv"),
    ]);
    expect(listDownloadOwnedFilePaths({ torrent: null })).toEqual([]);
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
});
