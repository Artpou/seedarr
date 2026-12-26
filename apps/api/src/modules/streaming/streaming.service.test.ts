import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { Download } from "@/modules/download/download.schema";
import { download as downloadTable } from "@/modules/download/download.schema";
import { createTestDb, sampleTorrent, seedTestUser, testDbRef } from "@/tests/test.helper";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { PassThrough } from "node:stream";

const { getActiveTorrent, findLargestVideoFile, probeVideoStreams, convertToFragmentedMp4Stream } = vi.hoisted(() => ({
  getActiveTorrent: vi.fn(),
  findLargestVideoFile: vi.fn(),
  probeVideoStreams: vi.fn(),
  convertToFragmentedMp4Stream: vi.fn(),
}));

vi.mock("@/modules/download/webtorrent/webtorrent-manager", () => ({
  torrentClient: { getActiveTorrent },
}));

vi.mock("@/modules/download/webtorrent/webtorrent.service", () => ({
  findLargestVideoFile,
}));

vi.mock("@/modules/storage-config/remote/remote-storage.service", () => ({
  remoteStorageService: {
    createReadStream: vi.fn(),
  },
}));

vi.mock("@/shared/helpers/video.helper", () => ({
  probeVideoStreams,
  convertToFragmentedMp4Stream,
  getVideoInputFormat: (name: string) => (name.endsWith(".mkv") ? "matroska" : undefined),
}));

const { mediaRepository } = await import("@/modules/media/media.repository");
const { StreamingService } = await import("./streaming.service");
const { getCachedStreamSource, invalidateStreamSource, setCachedStreamSource } = await import(
  "./streaming-cache.helper"
);

describe("StreamingService", () => {
  let tmpRoot: string;
  let previousDownloadsPath: string | undefined;
  const envBackup: Record<string, string | undefined> = {};
  const user = {
    id: "user-1",
    username: "u",
    role: "member" as const,
    createdAt: new Date(),
  } as import("@/modules/user/user.schema").User;
  const service = new StreamingService(user);

  beforeEach(async () => {
    tmpRoot = await fs.mkdtemp(path.join(os.tmpdir(), "seedarr-stream-"));
    previousDownloadsPath = process.env.DOWNLOADS_PATH;
    process.env.DOWNLOADS_PATH = tmpRoot;
    for (const key of ["HARDLINK_PATH", "HARDLINK_MOVIE_PATH", "HARDLINK_TV_PATH"]) {
      envBackup[key] = process.env[key];
    }
    testDbRef.current = createTestDb();
    seedTestUser(testDbRef.current, user);
    getActiveTorrent.mockReset();
    findLargestVideoFile.mockReset();
    probeVideoStreams.mockReset();
    convertToFragmentedMp4Stream.mockReset();
  });

  afterEach(async () => {
    process.env.DOWNLOADS_PATH = previousDownloadsPath;
    for (const [key, value] of Object.entries(envBackup)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
    vi.restoreAllMocks();
    await fs.rm(tmpRoot, { recursive: true, force: true });
  });

  const files = (file: string) => [{ name: path.basename(file), path: file, length: 1 }];

  function dl(overrides: Partial<Download> = {}): Download {
    return {
      id: "dl-1",
      userId: user.id,
      torrent: {
        name: "Movie",
        done: true,
        progress: 1,
        length: 100,
        durationSeconds: 90,
        files: files("Movie/Movie.mkv"),
      },
      createdAt: new Date(),
      ...overrides,
    } as Download;
  }

  it("resolves local disk source and playback info", async () => {
    const folder = path.join(tmpRoot, "Movie");
    await fs.mkdir(folder);
    await fs.writeFile(path.join(folder, "Movie.mkv"), Buffer.alloc(2048));

    invalidateStreamSource("dl-1");
    const info = await service.getPlaybackInfo(dl());
    expect(info).toMatchObject({ mode: "direct", seekable: true, origin: "local", duration: 90 });
  });

  it("uses cache on second resolveSourceInfo", async () => {
    const folder = path.join(tmpRoot, "Movie");
    await fs.mkdir(folder);
    await fs.writeFile(path.join(folder, "Movie.mkv"), Buffer.alloc(1024));
    invalidateStreamSource("dl-1");

    const first = await service.resolveSourceInfo(dl());
    const second = await service.resolveSourceInfo(dl());
    expect(first).toEqual(second);
    expect(first?.fileName).toBe("Movie.mkv");
  });

  it("falls back to active torrent file metadata", async () => {
    invalidateStreamSource("dl-torrent");
    getActiveTorrent.mockReturnValue({ name: "Live" });
    findLargestVideoFile.mockReturnValue({ name: "Live.mkv", length: 999 });

    const info = await service.resolveSourceInfo(
      dl({ id: "dl-torrent", torrent: { name: "Live", done: false, progress: 0.2 } as Download["torrent"] }),
    );
    expect(info).toEqual({ size: 999, fileName: "Live.mkv", hasTorrentFile: true });
  });

  it("plays the requested episode, not the largest one", async () => {
    const folder = path.join(tmpRoot, "Show");
    await fs.mkdir(folder);
    await fs.writeFile(path.join(folder, "Show.S01E01.mkv"), Buffer.alloc(200));
    await fs.writeFile(path.join(folder, "Show.S01E02.mkv"), Buffer.alloc(100));
    const pack = dl({
      id: "dl-pack",
      torrent: {
        name: "Show",
        done: true,
        files: [...files("Show/Show.S01E01.mkv"), ...files("Show/Show.S01E02.mkv")],
      } as Download["torrent"],
    });
    invalidateStreamSource("dl-pack");

    for (const episode of [2, 1, 2]) {
      const source = await service.resolveSourceInfo(pack, { season: 1, episode });
      expect(source?.fileName).toBe(`Show.S01E0${episode}.mkv`);
    }
    await expect(service.resolveSourceInfo(pack, { season: 1, episode: 3 })).resolves.toBeUndefined();
  });

  it("plays the requested episode from the server", async () => {
    invalidateStreamSource("dl-remote-pack");
    const pack = dl({
      id: "dl-remote-pack",
      torrent: null,
      remoteFiles: [
        { path: "tv/Show/Show.S01E01.mkv", size: 200 },
        { path: "tv/Show/Show.S01E02.mkv", size: 100 },
      ],
    });

    const source = await service.resolveSourceInfo(pack, { season: 1, episode: 2 });
    expect(source?.remotePath).toBe("tv/Show/Show.S01E02.mkv");
  });

  it("resolves the server copy when nothing is on the disk", async () => {
    invalidateStreamSource("dl-remote");
    const info = await service.resolveSourceInfo(
      dl({ id: "dl-remote", remoteFiles: [{ path: "movies/Remote/Remote.mkv", size: 500 }], torrent: null }),
    );
    expect(info).toMatchObject({ isRemote: true, remotePath: "movies/Remote/Remote.mkv", size: 500 });
  });

  it("prepareDirectStream returns 416 for unsatisfiable range", async () => {
    const folder = path.join(tmpRoot, "Movie");
    await fs.mkdir(folder);
    await fs.writeFile(path.join(folder, "Movie.mkv"), Buffer.alloc(100));
    invalidateStreamSource("dl-1");

    const result = await service.prepareDirectStream(dl(), "bytes=1000-2000");
    expect(result.status).toBe(416);
    expect(result.headers["Content-Range"]).toContain("*/100");
  });

  it("prepareDirectStream pipes local file bytes", async () => {
    const folder = path.join(tmpRoot, "Movie");
    await fs.mkdir(folder);
    await fs.writeFile(path.join(folder, "Movie.mkv"), Buffer.from("abcd"));
    invalidateStreamSource("dl-1");

    const result = await service.prepareDirectStream(dl(), undefined);
    expect(result.status).toBe(200);
    expect(result.pipe).toBeTypeOf("function");

    const chunks: Uint8Array[] = [];
    await result.pipe?.({
      onAbort: vi.fn(),
      pipe: async (webStream: ReadableStream<Uint8Array>) => {
        const reader = webStream.getReader();
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          if (value) chunks.push(value);
        }
      },
    } as never);
    expect(Buffer.concat(chunks).toString()).toBe("abcd");
  });

  it("prepareLiveStream remuxes from file path", async () => {
    const folder = path.join(tmpRoot, "Movie");
    await fs.mkdir(folder);
    const filePath = path.join(folder, "Movie.mkv");
    await fs.writeFile(filePath, Buffer.from("mkvdata"));
    invalidateStreamSource("dl-1");

    const remuxStream = new PassThrough();
    convertToFragmentedMp4Stream.mockReturnValue({
      stream: remuxStream,
      destroy: vi.fn(),
    });
    queueMicrotask(() => {
      remuxStream.write("mp4");
      remuxStream.end();
    });

    const result = await service.prepareLiveStream(dl());
    expect(result.headers["Content-Type"]).toBe("video/mp4");
    expect(result.headers["X-Video-Duration"]).toBe("90");

    const chunks: Uint8Array[] = [];
    await result.pipe({
      onAbort: vi.fn(),
      pipe: async (webStream: ReadableStream<Uint8Array>) => {
        const reader = webStream.getReader();
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          if (value) chunks.push(value);
        }
      },
    } as never);
    expect(Buffer.concat(chunks).toString()).toBe("mp4");
  });

  it("returns cached duration from torrent without probing", async () => {
    const folder = path.join(tmpRoot, "Movie");
    await fs.mkdir(folder);
    await fs.writeFile(path.join(folder, "Movie.mkv"), Buffer.alloc(512));
    invalidateStreamSource("dl-probe");

    testDbRef.current
      .insert(downloadTable)
      .values({
        id: "dl-probe",
        userId: user.id,
        torrent: sampleTorrent({ name: "Movie", done: true, length: 512, durationSeconds: 55 }),
        createdAt: new Date(),
      })
      .run();

    const info = await service.getPlaybackInfo(
      dl({
        id: "dl-probe",
        torrent: {
          name: "Movie",
          done: true,
          length: 512,
          durationSeconds: 55,
          files: files("Movie/Movie.mkv"),
        } as Download["torrent"],
      }),
    );
    expect(info.duration).toBe(55);
    expect(probeVideoStreams).not.toHaveBeenCalled();
  });

  it("returns null duration when not stored on torrent", async () => {
    const folder = path.join(tmpRoot, "Movie2");
    await fs.mkdir(folder);
    await fs.writeFile(path.join(folder, "Movie2.mkv"), Buffer.alloc(512));
    invalidateStreamSource("dl-no-dur");

    const info = await service.getPlaybackInfo(
      dl({
        id: "dl-no-dur",
        torrent: { name: "Movie2", done: true, length: 512, files: files("Movie2/Movie2.mkv") } as Download["torrent"],
      }),
    );
    expect(info.duration).toBeNull();
    expect(probeVideoStreams).not.toHaveBeenCalled();
  });

  it("throws NotFound when no source exists", async () => {
    invalidateStreamSource("dl-missing");
    getActiveTorrent.mockReturnValue(undefined);
    await expect(service.getPlaybackInfo(dl({ id: "dl-missing", torrent: null }))).rejects.toThrow(/Video file/);
  });

  it("re-resolves from library when cached staging path was removed after hardlink", async () => {
    process.env.HARDLINK_PATH = path.join(tmpRoot, "lib");
    process.env.HARDLINK_MOVIE_PATH = "movies";

    const staging = path.join(tmpRoot, "Movie");
    const libDir = path.join(tmpRoot, "lib", "movies", "Dune (2021)");
    await fs.mkdir(staging, { recursive: true });
    await fs.mkdir(libDir, { recursive: true });
    const libVideo = path.join(libDir, "dune.mkv");
    await fs.writeFile(libVideo, Buffer.from("from-library"));

    const download = dl({
      id: "dl-hardlink",
      mediaId: 42,
      libraryFiles: [{ path: libVideo, size: 12 }],
      torrent: {
        name: "Dune.2021.1080p",
        done: true,
        progress: 1,
        length: 12,
        durationSeconds: 10,
      } as Download["torrent"],
    });

    vi.spyOn(mediaRepository, "find").mockResolvedValue({
      id: 42,
      type: "movie",
      title: "Dune",
      release_date: "2021-01-01",
    } as never);

    const staleStagingFile = path.join(staging, "Dune.mkv");
    setCachedStreamSource("dl-hardlink", {
      size: 4,
      fileName: "Dune.mkv",
      filePath: staleStagingFile,
    });

    const info = await service.resolveSourceInfo(download);
    expect(info?.filePath).toBe(libVideo);
    expect(getCachedStreamSource("dl-hardlink")?.filePath).toBe(libVideo);
  });
});
