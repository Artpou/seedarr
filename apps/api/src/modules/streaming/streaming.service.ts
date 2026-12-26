import type { StreamingApi } from "hono/utils/stream";

import { BadRequestError, NotFoundError } from "@/shared/errors/error";
import { logger } from "@/shared/helpers/logger.helper";
import { pipeNodeStream } from "@/shared/helpers/stream.helper";
import { convertToFragmentedMp4Stream, getVideoInputFormat, type RemuxInput } from "@/shared/helpers/video.helper";
import { AuthenticatedService } from "@/shared/services/authenticated.service";

import { downloadRepository } from "@/modules/download/download.repository";
import type { Download } from "@/modules/download/download.schema";
import { type PlaybackEpisodeScope, resolveDownloadLocalVideo } from "@/modules/download/paths.helper";
import { filterByEpisodes, largestVideo, videosOf } from "@/modules/download/stored-files.helper";
import { findLargestVideoFile } from "@/modules/download/webtorrent/webtorrent.service";
import { torrentClient } from "@/modules/download/webtorrent/webtorrent-manager";
import { remoteStorageService } from "@/modules/storage-config/remote/remote-storage.service";
import fsSync from "node:fs";
import fs from "node:fs/promises";
import path from "node:path";
import { acquireStreamLease } from "./lease/streaming-lease";
import { type ByteRange, buildStreamHeaders, parseRangeHeader } from "./streaming.helper";
import {
  getCachedStreamSource,
  invalidateStreamSource,
  type StreamSourceInfo,
  setCachedStreamSource,
} from "./streaming-cache.helper";
import { StreamingSubtitleService } from "./subtitle/streaming-subtitle.service";

export type { StreamSourceInfo } from "./streaming-cache.helper";

type PlaybackMode = "direct" | "live";

export interface PlaybackInfo {
  mode: PlaybackMode;
  duration: number | null;
  seekable: boolean;
  origin: "local" | "remote" | "torrent";
}

export interface DirectStreamResult {
  status: 200 | 206 | 416;
  headers: Record<string, string>;
  pipe?: (honoStream: StreamingApi) => Promise<void>;
}

export interface LiveStreamResult {
  headers: Record<string, string>;
  pipe: (honoStream: StreamingApi) => Promise<void>;
}

/** The requested episode, else the episodes the download was started for. */
function wantedEpisodes(download: Download, scope?: PlaybackEpisodeScope) {
  const { season, episode } = scope ?? {};
  return season != null && episode != null ? [{ season, episode }] : (download.torrent?.tvScope?.wanted ?? []);
}

function episodeKey(scope?: PlaybackEpisodeScope): string {
  return scope?.season != null && scope.episode != null ? `${scope.season}-${scope.episode}` : "";
}

export class StreamingService extends AuthenticatedService {
  private readonly subtitles = new StreamingSubtitleService();

  async getDownload(id: string): Promise<Download> {
    return downloadRepository.get(id);
  }

  async resolveSourceInfo(download: Download, scope?: PlaybackEpisodeScope): Promise<StreamSourceInfo | undefined> {
    const key = episodeKey(scope);
    const cached = getCachedStreamSource(download.id, key);
    if (cached) {
      if (await this.isSourceStillValid(download, cached)) return cached;
      invalidateStreamSource(download.id);
    }

    const info = await this.computeSourceInfo(download, scope);
    if (info) setCachedStreamSource(download.id, info, key);
    return info;
  }

  async getPlaybackInfo(download: Download, scope?: PlaybackEpisodeScope): Promise<PlaybackInfo> {
    const source = await this.resolveSourceInfo(download, scope);
    if (!source) throw new NotFoundError("Video file");

    const origin: PlaybackInfo["origin"] = source.isRemote ? "remote" : source.filePath ? "local" : "torrent";
    const canDirect = Boolean(source.filePath || source.remotePath || source.hasTorrentFile);
    const mode: PlaybackMode = canDirect ? "direct" : "live";
    const duration = this.resolveDuration(download);

    logger.info("STREAM", `playback info ${download.id}: mode=${mode} origin=${origin} file=${source.fileName}`);

    return { mode, duration, seekable: mode === "direct", origin };
  }

  async prepareDirectStream(
    download: Download,
    rangeHeader: string | undefined,
    scope?: PlaybackEpisodeScope,
  ): Promise<DirectStreamResult> {
    const source = await this.resolveSourceInfo(download, scope);
    if (!source) throw new NotFoundError("Video file");
    if (!source.filePath && !source.remotePath && !source.hasTorrentFile) {
      throw new BadRequestError("Direct streaming requires a seekable source");
    }

    const range = parseRangeHeader(rangeHeader, source.size);
    if (range === "unsatisfiable") {
      return { status: 416, headers: { "Content-Range": `bytes */${source.size}` } };
    }

    logger.debug(
      "STREAM",
      `direct ${download.id}: ${range ? `${range.start}-${range.end}` : "full"} ${source.fileName}`,
    );

    return {
      status: range ? 206 : 200,
      headers: buildStreamHeaders(source.fileName, source.size, range),
      pipe: (honoStream) => this.pipeSource(download, source, range, honoStream),
    };
  }

  async prepareLiveStream(download: Download, scope?: PlaybackEpisodeScope): Promise<LiveStreamResult> {
    const source = await this.resolveSourceInfo(download, scope);
    if (!source) throw new NotFoundError("Video file");

    logger.info("STREAM", `live remux ${download.id}: file=${source.fileName}`);
    const headers: Record<string, string> = { "Content-Type": "video/mp4" };
    if (download.torrent?.durationSeconds) headers["X-Video-Duration"] = String(download.torrent.durationSeconds);

    return {
      headers,
      pipe: (honoStream) => this.pipeLiveSource(download, source, honoStream),
    };
  }

  // --- Private: source resolution ---

  private async computeSourceInfo(
    download: Download,
    scope?: PlaybackEpisodeScope,
  ): Promise<StreamSourceInfo | undefined> {
    const activeTorrent = download.torrent?.done ? undefined : torrentClient.getActiveTorrent(download.id);
    if (activeTorrent) {
      const files = filterByEpisodes(activeTorrent.files, wantedEpisodes(download, scope));
      const videoFile = findLargestVideoFile({ files });
      if (!videoFile) return undefined;
      return { size: videoFile.length, fileName: videoFile.name, hasTorrentFile: true };
    }

    return (await this.resolveFromDisk(download, scope)) ?? this.resolveFromRemote(download, scope);
  }

  private resolveFromRemote(download: Download, scope?: PlaybackEpisodeScope): StreamSourceInfo | undefined {
    const video = largestVideo(filterByEpisodes(videosOf(download.remoteFiles), wantedEpisodes(download, scope)));
    if (!video) return undefined;
    return { size: video.size, fileName: path.posix.basename(video.path), remotePath: video.path, isRemote: true };
  }

  private async resolveFromDisk(
    download: Download,
    scope?: PlaybackEpisodeScope,
  ): Promise<StreamSourceInfo | undefined> {
    const local = await resolveDownloadLocalVideo(download, scope);
    if (!local) return undefined;
    return { size: local.size, fileName: local.fileName, filePath: local.filePath };
  }

  /** The downloads copy is released once the library has it; torrent session may be unloaded. */
  private async isSourceStillValid(download: Download, source: StreamSourceInfo): Promise<boolean> {
    if (source.isRemote || source.remotePath) return true;

    if (source.filePath) {
      try {
        await fs.access(source.filePath);
        return true;
      } catch {
        return false;
      }
    }

    if (source.hasTorrentFile) {
      return Boolean(torrentClient.getActiveTorrent(download.id));
    }

    return true;
  }

  // --- Private: streaming ---

  private async pipeSource(
    download: Download,
    source: StreamSourceInfo,
    range: ByteRange | undefined,
    honoStream: StreamingApi,
  ): Promise<void> {
    const releaseLease = acquireStreamLease(download.id);
    const cleanups: Array<() => void> = [];
    honoStream.onAbort(() => {
      for (const fn of cleanups) fn();
      releaseLease();
    });

    try {
      const input = await this.openInput(download, source, range, cleanups);
      if (!input) throw new NotFoundError("Stream source unavailable");
      await pipeNodeStream(honoStream, input);
    } finally {
      releaseLease();
    }
  }

  private async pipeLiveSource(download: Download, source: StreamSourceInfo, honoStream: StreamingApi): Promise<void> {
    const releaseLease = acquireStreamLease(download.id);
    const cleanups: Array<() => void> = [];
    honoStream.onAbort(() => {
      for (const fn of cleanups) fn();
      releaseLease();
    });

    try {
      let remuxInput: RemuxInput;
      if (source.filePath) {
        remuxInput = { filePath: source.filePath };
      } else {
        const input = await this.openInput(download, source, undefined, cleanups);
        if (!input) throw new NotFoundError("Stream source unavailable");
        remuxInput = { stream: input };
      }

      const remuxed = convertToFragmentedMp4Stream(remuxInput, {
        inputFormat: getVideoInputFormat(source.fileName),
        video: "copy",
        audio: "aac",
      });
      cleanups.push(remuxed.destroy);
      await pipeNodeStream(honoStream, remuxed.stream);
    } finally {
      releaseLease();
    }
  }

  private async openInput(
    download: Download,
    source: StreamSourceInfo,
    range: ByteRange | undefined,
    cleanups: Array<() => void>,
  ): Promise<NodeJS.ReadableStream | undefined> {
    if (source.isRemote && source.remotePath) {
      try {
        const remote = await remoteStorageService.createReadStream(source.remotePath, range);
        if (!remote) return undefined;
        if (remote.cleanup) cleanups.push(remote.cleanup);
        return remote.stream;
      } catch (error) {
        logger.warn("STREAM", `Remote read failed: ${error}`);
        return undefined;
      }
    }

    const opened = this.openLocalStream(download, source, range);
    cleanups.push(() => {
      if ("destroy" in opened && typeof opened.destroy === "function") opened.destroy();
    });
    return opened;
  }

  private openLocalStream(download: Download, source: StreamSourceInfo, range?: ByteRange): NodeJS.ReadableStream {
    if (source.hasTorrentFile) {
      const activeTorrent = torrentClient.getActiveTorrent(download.id);
      if (activeTorrent) {
        // The file chosen for this request, which may not be the largest one.
        const videoFile = activeTorrent.files.find((file) => file.name === source.fileName);
        if (videoFile) {
          return range ? videoFile.createReadStream(range) : videoFile.createReadStream();
        }
      }
    }
    if (source.filePath) {
      return range ? fsSync.createReadStream(source.filePath, range) : fsSync.createReadStream(source.filePath);
    }
    throw new NotFoundError("Video file");
  }

  // --- Private: duration (read-only — probed on download complete, not on GET /info) ---

  private resolveDuration(download: Download): number | null {
    const cached = download.torrent?.durationSeconds;
    if (cached != null && cached > 0) return cached;
    return null;
  }

  listExternalSubtitles(
    download: Download,
    scope?: { season?: number; episode?: number },
  ): Promise<{ paths: string[] }> {
    return this.subtitles.listExternalSubtitles(download, scope);
  }

  getSubtitleFile(download: Download, rawFilePath: string): Promise<{ content: string; contentType: string }> {
    return this.subtitles.getSubtitleFile(download, rawFilePath);
  }
}
