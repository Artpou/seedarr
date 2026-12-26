import { formatError, VIDEO_EXTENSIONS } from "@seedarr/shared";

import { logger } from "@/shared/helpers/logger.helper";
import {
  listDownloadOwnedFilePaths,
  ownedFileRelativePath,
  pruneEmptyStagingParents,
  resolveDownloadStagingPath,
  resolveWithinDownloads,
} from "@/shared/helpers/path.helper";

import { activityFor } from "@/modules/activity/activity.service";
import { downloadRepository } from "@/modules/download/download.repository";
import type { Download } from "@/modules/download/download.schema";
import { getOrganizedMediaRelativePath } from "@/modules/download/paths.helper";
import { mediaRepository } from "@/modules/media/media.repository";
import { moduleRepository } from "@/modules/module/module.repository";
import { remoteStorageService } from "@/modules/storage-config/remote/remote-storage.service";
import { waitUntilNoStreams } from "@/modules/streaming/lease/streaming-lease";
import { invalidateStreamSource } from "@/modules/streaming/streaming-cache.helper";
import { listSidecarSubtitlePaths, removeSidecarSubtitles } from "@/modules/subtitle/subtitle-path.helper";
import fs from "node:fs/promises";
import { torrentClient, UNMARK_DESTROYING_DELAY_MS } from "../webtorrent/webtorrent-manager";

const activeTransfers = new Set<string>();

export function isTransferInProgress(downloadId: string): boolean {
  return activeTransfers.has(downloadId);
}

async function resolveMediaRow(mediaId: number | null | undefined) {
  if (!mediaId) return null;
  return (await mediaRepository.find(mediaId)) ?? null;
}

async function resolveOrganizedTransferPath(dl: {
  mediaId: number | null;
  torrent?: { name?: string } | null;
}): Promise<string> {
  const mediaRow = await resolveMediaRow(dl.mediaId);
  const paths = await remoteStorageService.getMediaPaths();
  const torrentName = dl.torrent?.name ?? "download";

  if (!mediaRow) {
    const mediaType = null;
    return remoteStorageService.resolveTransferPath(torrentName, mediaType);
  }

  const basePath = mediaRow.type === "tv" ? paths.tvPath : paths.moviePath;
  return getOrganizedMediaRelativePath(mediaRow, basePath);
}

async function listTransferLocalPaths(dl: Download): Promise<string[]> {
  const paths = new Set<string>();
  for (const ownedPath of listDownloadOwnedFilePaths(dl)) {
    const stats = await fs.stat(ownedPath).catch(() => null);
    if (!stats) continue;
    paths.add(ownedPath);
    if (stats.isFile() && VIDEO_EXTENSIONS.test(ownedPath)) {
      for (const subtitlePath of await listSidecarSubtitlePaths(ownedPath)) paths.add(subtitlePath);
    }
  }
  if (paths.size > 0) return [...paths];

  const staging = resolveDownloadStagingPath(dl) ?? (dl.torrent?.name ? resolveWithinDownloads(dl.torrent.name) : null);
  return staging ? [staging] : [];
}

/** Tear down any in-memory WebTorrent session for this download (files may already be gone). */
function unloadTorrentSession(downloadId: string): void {
  const active = torrentClient.getActiveTorrent(downloadId);
  if (!active) return;

  torrentClient.markDestroying(downloadId);
  torrentClient.deleteActiveTorrent(downloadId);
  try {
    active.destroy({ destroyStore: false });
  } catch {
    // already destroyed
  }
  setTimeout(() => torrentClient.unmarkDestroying(downloadId), UNMARK_DESTROYING_DELAY_MS);
}

/** Mark transfer started in DB so the UI can poll immediately (auto + manual). */
export async function markTransferStarting(downloadId: string): Promise<void> {
  const dl = await downloadRepository.find(downloadId);
  if (!dl?.torrent) return;

  await downloadRepository.updateTorrent(downloadId, { transferring: true, transferProgress: 0 }, { error: null });
}

export async function runRemoteTransfer(
  downloadId: string,
  options?: { replace?: boolean; isAutoTransfer?: boolean },
): Promise<void> {
  if (activeTransfers.has(downloadId)) {
    throw new Error("Transfer already in progress");
  }

  activeTransfers.add(downloadId);

  try {
    const dl = await downloadRepository.find(downloadId);
    if (!dl?.torrent?.name) throw new Error("Download not found or has no torrent name");
    if (!dl.torrent.done) throw new Error("Download is not complete");

    const torrentName = dl.torrent.name;
    const localPaths = await listTransferLocalPaths(dl);
    if (localPaths.length === 0) throw new Error("Download has no local files");
    const userId = dl.userId;
    const remotePath = await resolveOrganizedTransferPath(dl);
    const mediaRow = await resolveMediaRow(dl.mediaId);
    const videoFiles = localPaths.filter((filePath) => VIDEO_EXTENSIONS.test(filePath));
    const storedRemoteLocation =
      mediaRow?.type === "tv" && videoFiles.length === 1
        ? `${remotePath.replace(/\/+$/, "")}/${ownedFileRelativePath(dl, videoFiles[0] ?? "")}`
        : remotePath;
    const storageModuleId = await moduleRepository.getEnabledStorageModuleId();

    if (!dl.torrent.transferring) {
      await markTransferStarting(downloadId);
    }

    const shouldReplace = Boolean(options?.replace || dl.remoteLocation);
    if (shouldReplace) {
      logger.info("TRANSFER", `Replacing existing remote files under: ${remotePath}`);
    }

    logger.info("TRANSFER", `Transferring to remote: ${remotePath}`);

    const totalSize = dl.torrent.length ?? 0;
    let lastProgressAt = Date.now();
    let lastProgressBytes = 0;

    const reportProgress = async (progress: number) => {
      const now = Date.now();
      const elapsed = (now - lastProgressAt) / 1000;
      const currentBytes = progress * totalSize;
      const speed = elapsed > 0 ? (currentBytes - lastProgressBytes) / elapsed : 0;
      lastProgressAt = now;
      lastProgressBytes = currentBytes;

      await downloadRepository.updateTorrent(downloadId, {
        transferring: true,
        transferProgress: progress,
        transferSpeed: Math.max(0, Math.round(speed)),
      });
    };

    for (const [index, localPath] of localPaths.entries()) {
      const localStat = await fs.stat(localPath);
      const remoteTarget = localStat.isFile()
        ? `${remotePath.replace(/\/+$/, "")}/${ownedFileRelativePath(dl, localPath)}`
        : remotePath;
      if (shouldReplace && localStat.isFile()) {
        await remoteStorageService.remove(remoteTarget);
      } else if (shouldReplace && mediaRow?.type !== "tv") {
        await remoteStorageService.remove(remotePath);
      }
      await remoteStorageService.transferDirectory(localPath, remoteTarget, async (progress) => {
        await reportProgress((index + progress) / localPaths.length);
      });
    }

    await downloadRepository.updateTorrent(
      downloadId,
      { transferring: false, transferProgress: 1 },
      { remoteLocation: storedRemoteLocation, moduleStorageId: storageModuleId, error: null },
    );

    invalidateStreamSource(downloadId);
    logger.info("TRANSFER", `Transfer complete: ${torrentName} -> ${remotePath}`);

    const shouldDeleteLocal =
      options?.isAutoTransfer === true && (await remoteStorageService.shouldDeleteLocalAfterTransfer());
    if (shouldDeleteLocal) {
      await waitUntilNoStreams(downloadId);
      unloadTorrentSession(downloadId);
      for (const deletePath of localPaths) {
        await fs.rm(deletePath, { recursive: true, force: true });
        await removeSidecarSubtitles(deletePath);
        await pruneEmptyStagingParents(deletePath);
      }
      await downloadRepository.update(downloadId, { torrent: null });
      logger.info("TRANSFER", `Deleted local files and cleared torrent data: ${torrentName}`);
    } else {
      logger.info("TRANSFER", `Kept local files after transfer: ${torrentName}`);
    }

    await activityFor(userId).log({
      action: "DOWNLOAD_TRANSFERRED",
      mediaId: dl.mediaId,
      moduleId: storageModuleId,
      metadata: { downloadId, remotePath, name: torrentName },
    });
  } catch (error) {
    const message = formatError(error);
    logger.error("TRANSFER", `Remote transfer failed for "${downloadId}": ${message}`);

    const dl = await downloadRepository.find(downloadId);
    if (dl?.torrent) {
      await downloadRepository.updateTorrent(
        downloadId,
        { transferring: false, transferProgress: undefined },
        { error: `Remote transfer failed: ${message}` },
      );
    }

    await activityFor(dl?.userId).log({
      action: "DOWNLOAD_TRANSFERRED",
      type: "ERROR",
      mediaId: dl?.mediaId,
      moduleId: dl?.moduleStorageId,
      metadata: { downloadId, error: message, name: dl?.torrent?.name },
    });

    throw error;
  } finally {
    activeTransfers.delete(downloadId);
  }
}
