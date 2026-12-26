import type { DownloadTorrentInput, PaginationQuery } from "@seedarr/contracts";
import { parseInfoHashFromMagnet } from "@seedarr/shared";
import type WebTorrent from "webtorrent";

import { BadRequestError, ForbiddenError, NotFoundError } from "@/shared/errors/error";
import { signToken } from "@/shared/helpers/crypto.helper";
import { logger } from "@/shared/helpers/logger.helper";
import { listPage } from "@/shared/helpers/pagination.helper";
import type { Paginate } from "@/shared/helpers/pagination.types";
import { resolveTorrentStorePath } from "@/shared/helpers/path.helper";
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
import { isLibraryAvailable, removeLibraryFiles } from "@/modules/download/local/local-library-hardlink";
import { enrichDownloadWithFiles, getMediaDownloadsFolder } from "@/modules/download/paths.helper";
import { mediaRepository } from "@/modules/media/media.repository";
import { remoteStorageService } from "@/modules/storage-config/remote/remote-storage.service";
import { invalidateStreamSource } from "@/modules/streaming/streaming-cache.helper";
import { autoDownloadSubtitle } from "@/modules/subtitle/subtitle-auto.helper";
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
    return downloads.map((d) => enrichDownloadWithFiles(d));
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

      if (dl.torrent || dl.libraryFiles?.length) localSeedarrUsed += size;
      if (dl.remoteFiles?.length) remoteSeedarrUsed += size;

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
    if (item.remoteFiles?.length) throw new BadRequestError("Already present on remote server");
    if (item.torrent.transferring || isTransferInProgress(id)) {
      throw new BadRequestError("Transfer already in progress");
    }

    const enabled = await remoteStorageService.isEnabled();
    if (!enabled) throw new BadRequestError("Remote storage is not enabled");

    const available = await remoteStorageService.isAvailable();
    if (!available) throw new BadRequestError("Remote storage server is unavailable");

    await markTransferStarting(id);

    runRemoteTransfer(id).catch((err) => {
      logger.error("DOWNLOAD", `Remote transfer failed for "${item.torrent?.name}": ${err}`);
    });

    return { success: true };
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

    const deletesLocal = scope !== "remote";
    const deletesRemote = scope !== "torrent";
    // Library files go with the local download, or with a "server" entry that has nothing else.
    const libraryFiles = !options?.unlink && (deletesLocal || !item.torrent) ? item.libraryFiles : null;
    const remoteFiles = !options?.unlink && deletesRemote ? item.remoteFiles : null;

    if (libraryFiles?.length) {
      const media = item.mediaId ? await mediaRepository.find(item.mediaId) : null;
      if (!(await isLibraryAvailable(media?.type === "tv" ? "tv" : "movie"))) {
        throw new BadRequestError("Library disk is not connected");
      }
    }
    if (remoteFiles?.length && !(await remoteStorageService.isAvailable())) {
      throw new BadRequestError("Remote storage server is unavailable");
    }

    if (libraryFiles?.length) await removeLibraryFiles(item);
    if (remoteFiles?.length) await remoteStorageService.removeFiles(remoteFiles.map((file) => file.path));
    if (deletesLocal) destroyLocalTorrentFiles(id, item);

    if (scope === "torrent" && item.remoteFiles?.length) {
      await downloadRepository.update(id, { torrent: null, libraryFiles: null, error: null });
    } else if (scope === "remote" && item.torrent) {
      await downloadRepository.update(id, { remoteFiles: null });
    } else {
      await downloadRepository.deleteWithProgress(id);
    }

    logger.info("DOWNLOAD", `Deleted download ${id}${item.torrent?.name ? `: ${item.torrent.name}` : ""}`);
    return { success: true };
  }
}
