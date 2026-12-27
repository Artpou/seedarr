import { describe, expect, it } from "vitest";

import { getDownloadFolder, getDownloadStatus, getTorrentFiles, hasFiles } from "./downloads.helper";

describe("downloads.helper", () => {
  it("hasFiles checks torrent or remote location", () => {
    expect(hasFiles(undefined)).toBe(false);
    expect(hasFiles({ torrent: null, libraryFiles: null } as never)).toBe(false);
    expect(hasFiles({ torrent: { name: "x" }, libraryFiles: null } as never)).toBe(true);
    expect(hasFiles({ torrent: null, remoteFiles: [{ path: "remote/a.mkv", size: 1 }] } as never)).toBe(true);
  });

  it("maps download status", () => {
    expect(getDownloadStatus({ error: "boom" })).toBe("failed");
    expect(getDownloadStatus({ torrent: null, remoteFiles: [{ path: "x/a.mkv", size: 1 }] })).toBe("completed");
    expect(getDownloadStatus({ torrent: null })).toBe("queued");
    expect(getDownloadStatus({ torrent: { done: true } })).toBe("completed");
    expect(getDownloadStatus({ torrent: { done: false, paused: true } })).toBe("paused");
    expect(getDownloadStatus({ torrent: { done: false, paused: false } })).toBe("downloading");
  });

  it("narrows torrent files arrays", () => {
    expect(getTorrentFiles({ torrent: null } as never)).toEqual([]);
    expect(getTorrentFiles({ torrent: { files: "bad" } } as never)).toEqual([]);
    expect(
      getTorrentFiles({
        torrent: { files: [{ name: "a.mkv", path: "a.mkv", length: 1 }] },
      } as never),
    ).toHaveLength(1);
  });

  it("reads the downloads folder from library files or the torrent path", () => {
    expect(
      getDownloadFolder({
        libraryFiles: [{ path: "/library/Movies/Dune (2021)/Dune.mkv", size: 1 }],
        torrent: { path: "/downloads/Dune (2021)", files: [{ path: "Dune.mkv" }] },
      } as never),
    ).toBe("/library/Movies/Dune (2021)");
    expect(
      getDownloadFolder({
        libraryFiles: null,
        torrent: {
          path: "/downloads/Show (2020)",
          files: [{ path: "Show/Season 01/Show.S01E01.mkv" }],
        },
      } as never),
    ).toBe("/downloads/Show (2020)/Show/Season 01");
    expect(
      getDownloadFolder({
        libraryFiles: null,
        torrent: { path: "/downloads/Dune (2021)", files: [{ path: "Dune.mkv" }] },
      } as never),
    ).toBe("/downloads/Dune (2021)");
  });
});
