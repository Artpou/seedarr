import type { DownloadTorrentInput, PaginationQuery } from "@seedarr/contracts";
import { isSubtitleFile, parseInfoHashFromMagnet, VIDEO_EXTENSIONS } from "@seedarr/shared";
import type WebTorrent from "webtorrent";

import { BadRequestError, ForbiddenError, NotFoundError } from "@/shared/errors/error";
import { signToken } from "@/shared/helpers/crypto.helper";
import { logger } from "@/shared/helpers/logger.helper";
import { listPage } from "@/shared/helpers/pagination.helper";
import type { Paginate } from "@/shared/helpers/pagination.types";
import {
  listDownloadOwnedFilePaths,
  ownedFileRelativePath,
  removeLocalLibraryPath,
  resolveLocalLibraryPath,
  resolveTorrentStorePath,
} from "@/shared/helpers/path.helper";
import { IdentifiableService } from "@/shared/services/authenticated.service";

import { ROLE_LEVELS } from "@/modules/auth/role.guard";
import { downloadRepository } from "@/modules/download/download.repository";
import type { Download, DownloadStats, TvScope } from "@/modules/download/download.schema";
import {
  applyTorrentFilePolicy,
  assertTvScopeForRequest,
  buildTvScopeFromRequest,
} from "@/modules/download/download-tv-scope.helper";
import {
  type DownloadableFile,
  getDownloadableFile,
  getLocalDiskSpace,
} from "@/modules/download/local/local-file.helper";
import {
  enrichDownloadWithFiles,
  getMediaDownloadsFolder,
  getPlannedRemoteDownloadFields,
} from "@/modules/download/paths.helper";
import { mediaRepository } from "@/modules/media/media.repository";
import { remoteStorageService } from "@/modules/storage-config/remote/remote-storage.service";
import { invalidateStreamSource } from "@/modules/streaming/streaming-cache.helper";
import { autoDownloadSubtitle } from "@/modules/subtitle/subtitle-auto.helper";
import { removeSidecarSubtitles } from "@/modules/subtitle/subtitle-path.helper";
import { resolveTorrentSource } from "@/modules/torrent/torrent-source.helper";
import fs from "node:fs/promises";
import path from "node:path";
import { isTransferInProgress, markTransferStarting, runRemoteTransfer } from "./remote/remote-transfer.helper";
import {
  destroyLocalTorrentFiles,
  extractTorrentLiveData,
  pauseTorrent,
  reannounceTorrent,
  recheckTorrent,
  resumeTorrent,
  waitForTorrentReady,
} from "./webtorrent/webtorrent.service";
import { torrentClient } from "./webtorrent/webtorrent-manager";
import { setupTorrentHandlers } from "./webtorrent/webtorrent-sync";

const DOWNLOAD_FILE_TOKEN_TTL_SECONDS = 60;

function libraryJoin(location: string, name: string): string {
  if (path.isAbsolute(location)) return path.join(location, name);
  return `${location.replace(/\/+$/, "")}/${name}`;
}

function libraryParent(location: string): string {
  if (path.isAbsolute(location)) return path.dirname(location);
  const normalized = location.replace(/\/+$/, "");
  const index = normalized.lastIndexOf("/");
  return index === -1 ? "" : normalized.slice(0, index);
}

function locationsOverlap(left: string, right: string): boolean {
  const a = left.replace(/\/+$/, "");
  const b = right.replace(/\/+$/, "");
  return a === b || a.startsWith(`${b}/`) || b.startsWith(`${a}/`);
}

async function removeLibraryPath(location: string): Promise<void> {
  if (await removeLocalLibraryPath(location)) {
    logger.info("DOWNLOAD", `Deleted local library path: ${location}`);
    return;
  }
  await remoteStorageService.remove(location);
  logger.info("DOWNLOAD", `Deleted remote file: ${location}`);
}

async function removeLibrarySidecars(videoLocation: string): Promise<void> {
  const localVideo = resolveLocalLibraryPath(videoLocation);
  if (localVideo) {
    await removeSidecarSubtitles(localVideo);
    return;
  }

  const parent = libraryParent(videoLocation);
  const videoBase = path.basename(videoLocation, path.extname(videoLocation));
  const files = await remoteStorageService.listFiles(parent).catch(() => []);
  for (const file of files) {
    if (!isSubtitleFile(file.name)) continue;
    const subBase = file.name.replace(/\.(srt|vtt|ass|ssa)$/i, "");
    if (subBase !== videoBase && !subBase.startsWith(`${videoBase}.`)) continue;
    await remoteStorageService.remove(libraryJoin(parent, file.name)).catch(() => undefined);
  }
}

async function removeDownloadLibraryFiles(item: Download): Promise<void> {
  const location = item.remoteLocation;
  if (!location) return;

  const mediaRow = item.mediaId ? await mediaRepository.find(item.mediaId) : null;
  if (mediaRow?.type !== "tv") {
    await removeLibraryPath(location);
    return;
  }

  if (VIDEO_EXTENSIONS.test(location)) {
    await removeLibraryPath(location);
    await removeLibrarySidecars(location);
    return;
  }

  const ownedPaths = item.torrent?.files?.length ? listDownloadOwnedFilePaths(item) : [];
  if (ownedPaths.length === 0) {
    const siblings = item.mediaId ? await downloadRepository.findByMediaId(item.mediaId) : [];
    const shared = siblings.some(
      (other) => other.id !== item.id && other.remoteLocation && locationsOverlap(other.remoteLocation, location),
    );
    if (!shared) await removeLibraryPath(location);
    return;
  }

  for (const ownedPath of ownedPaths) {
    const relative = ownedFileRelativePath(item, ownedPath);
    const fileLocation = libraryJoin(location, relative);
    await removeLibraryPath(fileLocation).catch(() => undefined);
    if (VIDEO_EXTENSIONS.test(relative)) await removeLibrarySidecars(fileLocation);
  }

  const localDir = resolveLocalLibraryPath(location);
  if (localDir) {
    const leftover = await fs.readdir(localDir).catch(() => ["keep"]);
    if (leftover.length === 0) await fs.rmdir(localDir).catch(() => undefined);
  }
}

/** Magnet URIs need longer — peers must be discovered before metadata arrives. */
const METADATA_TIMEOUT_MAGNET_MS = 10_000;
/** .torrent buffers already carry metadata; only wait for ready/error. */
const METADATA_TIMEOUT_FILE_MS = 5_000;

export class DownloadService extends IdentifiableService<Download> {
  async getMany(args?: { ids?: string[] }): Promise<Download[]> {
    return downloadRepository.findManyVisible({ ids: args?.ids });
  }

  async list(query: PaginationQuery): Promise<Paginate<Download>> {
    if (query.ids?.length) {
      const results = await this.getMany({ ids: query.ids });
      return { results, page: 1, hasMore: false, total: results.length };
    }

    return listPage(
      query,
      (opts) => downloadRepository.findManyVisible(opts),
      () => downloadRepository.countVisible(),
    );
  }

  async getByMediaId(mediaId: number): Promise<Download[]> {
    const downloads = await downloadRepository.findByMediaIdVisible(mediaId);
    return Promise.all(downloads.map((d) => enrichDownloadWithFiles(d)));
  }

  private async requireDownload(id: string): Promise<Download> {
    const [item] = await this.getMany({ ids: [id] });
    if (!item) throw new NotFoundError("Download");
    return item;
  }

  async getStats(): Promise<DownloadStats> {
    const downloads = await downloadRepository.findManyVisibleWithMedia();

    let totalSize = 0;
    let downloadSpeed = 0;
    let uploadSpeed = 0;
    let peers = 0;
    let activeDownloads = 0;
    let activeUploads = 0;
    const movies = { count: 0, totalSize: 0 };
    const tv = { count: 0, totalSize: 0 };

    let localSeedarrUsed = 0;
    let remoteSeedarrUsed = 0;

    for (const dl of downloads) {
      const size = dl.size ?? dl.torrent?.length ?? 0;
      totalSize += size;

      const mediaType = dl.media?.type;
      if (mediaType === "movie") {
        movies.count += 1;
        movies.totalSize += size;
      } else if (mediaType === "tv") {
        tv.count += 1;
        tv.totalSize += size;
      }

      // Local copy present when torrent metadata remains (cleared after delete-local transfer).
      if (dl.torrent) localSeedarrUsed += size;
      if (dl.remoteLocation) remoteSeedarrUsed += size;

      const torrent = dl.torrent;
      if (!torrent) continue;

      const isActive = torrent.transferring === true || (!torrent.done && !torrent.paused);
      if (isActive) {
        activeDownloads += 1;
        downloadSpeed += torrent.downloadSpeed ?? 0;
        peers += torrent.numPeers ?? 0;
      }

      if (!torrent.paused && (torrent.uploadSpeed ?? 0) > 0) {
        activeUploads += 1;
        uploadSpeed += torrent.uploadSpeed ?? 0;
      }
    }

    const [localDisk, remoteEnabled] = await Promise.all([
      getLocalDiskSpace(torrentClient.downloadPath),
      remoteStorageService.isEnabled(),
    ]);
    const remoteDisk = remoteEnabled ? await remoteStorageService.getDiskSpace() : null;
    const remoteProtocol = remoteDisk?.protocol ?? (await remoteStorageService.getProtocol());

    const local =
      localSeedarrUsed > 0
        ? {
            seedarrUsed: localSeedarrUsed,
            diskUsed: localDisk?.used ?? null,
            diskTotal: localDisk?.total ?? null,
          }
        : null;

    const isFtpManualQuota = remoteDisk?.protocol === "ftp" && remoteDisk.used === 0;
    const remote =
      remoteEnabled && remoteSeedarrUsed > 0
        ? {
            seedarrUsed: remoteSeedarrUsed,
            diskUsed: remoteDisk && !isFtpManualQuota ? remoteDisk.used : null,
            diskTotal: remoteDisk?.total ?? null,
            protocol: remoteProtocol ?? ("ftp" as const),
          }
        : null;

    return {
      count: downloads.length,
      totalSize,
      movies,
      tv,
      downloadSpeed,
      uploadSpeed,
      activeDownloads,
      activeUploads,
      peers,
      storage: { local, remote },
    };
  }

  async start(input: DownloadTorrentInput): Promise<Download | { status: "REMOTE_UNAVAILABLE" }> {
    const { preferLocal, season, episode, fullSeason, ...downloadInput } = input;

    if (!preferLocal && (await remoteStorageService.isEnabled())) {
      if (!(await remoteStorageService.isAvailable())) {
        logger.warn("DOWNLOAD", `Remote storage unavailable for media ${input.media.id}`);
        return { status: "REMOTE_UNAVAILABLE" };
      }
    }

    const torrentSource = await resolveTorrentSource(input.magnetUri);
    logger.debug("DOWNLOAD", `Resolved torrent source (magnet: ${torrentSource})`);

    const newMedia = await mediaRepository.upsert(input.media);

    const resolvedMediaType = newMedia.type ?? input.media.type;
    const tvScopeRequest = {
      season,
      episode,
      fullSeason,
      mediaType: (resolvedMediaType === "tv" ? "tv" : "movie") as "movie" | "tv",
    };

    const infoHashHint = typeof torrentSource === "string" ? parseInfoHashFromMagnet(torrentSource) : null;
    const existingByHash =
      infoHashHint && newMedia.id
        ? await downloadRepository.findByMediaIdAndInfoHash(newMedia.id, infoHashHint)
        : undefined;

    const stagingFolder = getMediaDownloadsFolder(newMedia);
    let addPath = torrentClient.downloadPath;
    if (stagingFolder) {
      addPath = path.join(torrentClient.downloadPath, stagingFolder);
      await fs.mkdir(addPath, { recursive: true });
    }

    const metadataTimeout = typeof torrentSource === "string" ? METADATA_TIMEOUT_MAGNET_MS : METADATA_TIMEOUT_FILE_MS;
    const existingScopeHint = existingByHash?.torrent?.tvScope;

    let torrent: WebTorrent.Torrent;
    let startedViaAttach = false;
    let effectiveScope: TvScope | null = null;

    const applyFileSelectionOnReady = (t: WebTorrent.Torrent): void => {
      const builtScope = buildTvScopeFromRequest(t, tvScopeRequest, existingScopeHint);
      effectiveScope = assertTvScopeForRequest(tvScopeRequest, builtScope ?? existingScopeHint ?? null);
      logger.info(
        "DOWNLOAD",
        `File selection on ready: mediaType=${tvScopeRequest.mediaType} season=${tvScopeRequest.season ?? "-"} episode=${tvScopeRequest.episode ?? "-"} fullSeason=${Boolean(tvScopeRequest.fullSeason)} wanted=${effectiveScope?.wanted?.map((e) => `${e.season}-${e.episode}`).join(",") || "(none)"} files=${t.files.length}`,
      );
      // Movies / no TV scope must opt into select-all. Missing scope must never expand a selective TV download.
      applyTorrentFilePolicy(t, effectiveScope, { selectAllIfEmpty: true });
    };

    if (existingByHash?.torrent?.magnetURI) {
      const reuseStorePath = existingByHash.torrent.path
        ? resolveTorrentStorePath(existingByHash)
        : path.resolve(addPath);
      torrent = await torrentClient.attachTorrent(
        existingByHash.id,
        existingByHash.torrent.magnetURI,
        existingByHash.torrent.infoHash ?? infoHashHint,
        reuseStorePath,
        applyFileSelectionOnReady,
      );
      startedViaAttach = true;
    } else {
      torrent = torrentClient.safeAdd(torrentSource, { path: addPath, deselect: true });
      await waitForTorrentReady(torrent, metadataTimeout, () => applyFileSelectionOnReady(torrent));
    }

    try {
      const plannedRemote = preferLocal ? null : await getPlannedRemoteDownloadFields(newMedia, input.name);

      const existingDownload =
        existingByHash ??
        (torrent.infoHash && newMedia.id
          ? await downloadRepository.findByMediaIdAndInfoHash(newMedia.id, torrent.infoHash)
          : undefined);

      if (existingDownload) {
        const liveData = extractTorrentLiveData(torrent, { tvScope: effectiveScope });
        if (stagingFolder) liveData.name = stagingFolder;
        if (preferLocal) liveData.skipAutoTransfer = true;

        await downloadRepository.updateTorrent(existingDownload.id, liveData, {
          size: liveData.length || null,
          ...(plannedRemote && !existingDownload.remoteLocation ? plannedRemote : {}),
        });

        setupTorrentHandlers(torrent, existingDownload.id, { tvScope: effectiveScope });
        void autoDownloadSubtitle(existingDownload.id);
        logger.info("DOWNLOAD", `Reused download ${existingDownload.id} for ${torrent.infoHash}`);

        const updated = await downloadRepository.find(existingDownload.id);
        if (!updated) throw new NotFoundError("Download");
        return updated;
      }

      const liveData = extractTorrentLiveData(torrent, { tvScope: effectiveScope });
      if (stagingFolder) liveData.name = stagingFolder;
      if (preferLocal) liveData.skipAutoTransfer = true;

      const newDownload = await downloadRepository.insert({
        ...downloadInput,
        userId: this.user.id,
        mediaId: newMedia.id,
        moduleIndexerId: input.moduleIndexerId,
        size: liveData.length || null,
        torrent: liveData,
        ...(plannedRemote ?? {}),
      });

      setupTorrentHandlers(torrent, newDownload.id, { tvScope: effectiveScope });
      void autoDownloadSubtitle(newDownload.id);

      logger.info("DOWNLOAD", `Started in background: ${input.name || torrent.infoHash}`);

      return newDownload;
    } catch (error) {
      try {
        const boundId = torrent.infoHash ? (await downloadRepository.findByInfoHash(torrent.infoHash))?.id : undefined;
        const isBound = boundId && torrentClient.getActiveTorrent(boundId) === torrent;
        if (!isBound && !startedViaAttach) {
          torrent.destroy();
        }
      } catch {
        logger.error("DOWNLOAD", `Error destroying torrent: ${error}`);
      }
      throw error;
    }
  }

  async pause(id: string): Promise<{ success: true }> {
    return pauseTorrent(id, await this.requireDownload(id));
  }

  async resume(id: string): Promise<{ success: true }> {
    return resumeTorrent(id, await this.requireDownload(id));
  }

  async recheck(id: string): Promise<{ success: true }> {
    return recheckTorrent(id, await this.requireDownload(id));
  }

  async reannounce(id: string): Promise<{ success: true }> {
    return reannounceTorrent(id, await this.requireDownload(id));
  }

  // --- Remote / file ---

  async transfer(id: string): Promise<{ success: true }> {
    const item = await this.requireDownload(id);
    if (!item.torrent?.done) throw new BadRequestError("Download is not complete");
    if (!item.torrent.name) throw new BadRequestError("No torrent name found");
    if (item.remoteLocation) throw new BadRequestError("Already present on remote server");
    if (item.torrent.transferring || isTransferInProgress(id)) {
      throw new BadRequestError("Transfer already in progress");
    }

    const enabled = await remoteStorageService.isEnabled();
    if (!enabled) throw new BadRequestError("Remote storage is not enabled");

    const available = await remoteStorageService.isAvailable();
    if (!available) throw new BadRequestError("Remote storage server is unavailable");

    await markTransferStarting(id);

    runRemoteTransfer(id, { replace: true }).catch((err) => {
      logger.error("DOWNLOAD", `Remote transfer failed for "${item.torrent?.name}": ${err}`);
    });

    return { success: true };
  }

  async listRemoteFiles(id: string): Promise<{ name: string; path: string; length: number }[]> {
    const item = await this.requireDownload(id);
    if (!item.remoteLocation) return [];
    return remoteStorageService.listFiles(item.remoteLocation);
  }

  createFileToken(id: string): { token: string } {
    return {
      token: signToken({ downloadId: id, userId: this.user.id }, DOWNLOAD_FILE_TOKEN_TTL_SECONDS),
    };
  }

  async getDownloadableFile(id: string): Promise<DownloadableFile> {
    return getDownloadableFile(id);
  }

  async reassignMedia(id: string, newMediaId: number): Promise<{ success: true }> {
    await this.requireDownload(id);
    await downloadRepository.update(id, { mediaId: newMediaId });
    return { success: true };
  }

  async batchDelete(ids: string[], options?: { dbOnly?: boolean }): Promise<{ deleted: number; skipped: number }> {
    const rows = await downloadRepository.findByIds(ids, { id: true, userId: true });

    let deleted = 0;
    let skipped = 0;

    for (const row of rows) {
      const canDelete = row.userId === this.user.id || this.roleLevel >= ROLE_LEVELS.admin;
      if (!canDelete) {
        skipped++;
        continue;
      }
      try {
        await this.delete(row.id, { dbOnly: options?.dbOnly, scope: "all" });
        deleted++;
      } catch {
        skipped++;
      }
    }

    if (skipped > 0) {
      logger.warn("DOWNLOAD", `Batch delete: ${deleted} deleted, ${skipped} skipped`);
    } else {
      logger.info("DOWNLOAD", `Batch deleted ${deleted} download(s)${options?.dbOnly ? " (db only)" : ""}`);
    }

    return { deleted, skipped };
  }

  async delete(
    id: string,
    options?: { dbOnly?: boolean; scope?: "torrent" | "remote" | "all"; unlink?: boolean },
  ): Promise<{ success: true }> {
    const item = await this.requireDownload(id);

    if (item.userId !== this.user.id && this.roleLevel < ROLE_LEVELS.admin) {
      throw new ForbiddenError();
    }

    const scope = options?.scope ?? "all";

    invalidateStreamSource(id);

    if (options?.dbOnly) {
      if (this.roleLevel < ROLE_LEVELS.admin) throw new ForbiddenError();
      await downloadRepository.deleteWithProgress(id);
      return { success: true };
    }

    if (scope === "all" || scope === "torrent") destroyLocalTorrentFiles(id, item);

    if ((scope === "all" || scope === "remote") && item.remoteLocation && !options?.unlink) {
      await removeDownloadLibraryFiles(item).catch((err) =>
        logger.warn("DOWNLOAD", `Failed to delete library files: ${err}`),
      );
    }

    const otherSideExists = scope === "torrent" ? item.remoteLocation : scope === "remote" ? item.torrent : false;
    if (scope === "all" || !otherSideExists) {
      await downloadRepository.deleteWithProgress(id);
    } else if (scope === "torrent") {
      await downloadRepository.update(id, { torrent: null, error: null });
    } else if (scope === "remote") {
      await downloadRepository.update(id, { remoteLocation: null });
    }

    logger.info("DOWNLOAD", `Deleted download ${id}${item.torrent?.name ? `: ${item.torrent.name}` : ""}`);
    return { success: true };
  }
}
