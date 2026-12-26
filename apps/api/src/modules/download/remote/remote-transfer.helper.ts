import { formatError, isVideoFile } from "@seedarr/shared";

import { logger } from "@/shared/helpers/logger.helper";
import {
  listDownloadOwnedFilePaths,
  ownedFileRelativePath,
  pruneEmptyStagingParents,
} from "@/shared/helpers/path.helper";

import { activityFor } from "@/modules/activity/activity.service";
import { downloadRepository } from "@/modules/download/download.repository";
import type { Download, StoredFile } from "@/modules/download/download.schema";
import { getOrganizedMediaRelativePath } from "@/modules/download/paths.helper";
import { commonDirectory, statStoredFile, videosOf } from "@/modules/download/stored-files.helper";
import { mediaRepository } from "@/modules/media/media.repository";
import { moduleRepository } from "@/modules/module/module.repository";
import { remoteStorageService } from "@/modules/storage-config/remote/remote-storage.service";
import { waitUntilNoStreams } from "@/modules/streaming/lease/streaming-lease";
import { invalidateStreamSource } from "@/modules/streaming/streaming-cache.helper";
import { listSidecarSubtitlePaths } from "@/modules/subtitle/subtitle-path.helper";
import fs from "node:fs/promises";
import path from "node:path";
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

type TransferFile = { local: string; relative: string; size: number; fromDownloads: boolean };

/** The downloads copy (with its subtitles) when it is still there, else the library copy. */
async function listTransferFiles(dl: Download): Promise<TransferFile[]> {
  const downloaded = new Map<string, TransferFile>();
  const add = async (local: string, relative: string) => {
    const file = await statStoredFile(local);
    if (file) downloaded.set(local, { local, relative, size: file.size, fromDownloads: true });
  };

  for (const owned of listDownloadOwnedFilePaths(dl)) {
    const relative = ownedFileRelativePath(dl, owned);
    await add(owned, relative);
    if (!isVideoFile(owned)) continue;
    for (const subtitle of await listSidecarSubtitlePaths(owned)) {
      await add(subtitle, path.posix.join(path.posix.dirname(relative), path.basename(subtitle)));
    }
  }
  if (downloaded.size > 0) return [...downloaded.values()];

  const library = dl.libraryFiles ?? [];
  const root = commonDirectory(videosOf(library).map((file) => path.dirname(file.path)));
  const files: TransferFile[] = [];
  for (const file of library) {
    if (!(await statStoredFile(file.path))) continue;
    files.push({ local: file.path, relative: path.relative(root, file.path), size: file.size, fromDownloads: false });
  }
  return files;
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

export async function runRemoteTransfer(downloadId: string, options?: { isAutoTransfer?: boolean }): Promise<void> {
  if (activeTransfers.has(downloadId)) {
    throw new Error("Transfer already in progress");
  }

  activeTransfers.add(downloadId);

  try {
    const dl = await downloadRepository.find(downloadId);
    if (!dl?.torrent?.name) throw new Error("Download not found or has no torrent name");
    if (!dl.torrent.done) throw new Error("Download is not complete");

    const torrentName = dl.torrent.name;
    const files = await listTransferFiles(dl);
    if (files.length === 0) throw new Error("Download has no local files");

    const userId = dl.userId;
    const remotePath = (await resolveOrganizedTransferPath(dl)).replace(/\/+$/, "");
    const storageModuleId = await moduleRepository.getEnabledStorageModuleId();

    if (!dl.torrent.transferring) {
      await markTransferStarting(downloadId);
    }

    logger.info("TRANSFER", `Transferring to remote: ${remotePath}`);

    const totalSize = files.reduce((sum, file) => sum + file.size, 0);
    let sentBytes = 0;
    let lastProgressAt = Date.now();
    let lastProgressBytes = 0;

    const reportProgress = async (currentBytes: number) => {
      const now = Date.now();
      const elapsed = (now - lastProgressAt) / 1000;
      const speed = elapsed > 0 ? (currentBytes - lastProgressBytes) / elapsed : 0;
      lastProgressAt = now;
      lastProgressBytes = currentBytes;

      await downloadRepository.updateTorrent(downloadId, {
        transferring: true,
        transferProgress: totalSize > 0 ? currentBytes / totalSize : 0,
        transferSpeed: Math.max(0, Math.round(speed)),
      });
    };

    // Each file is overwritten in place: nothing else in the remote folder is touched.
    const remoteFiles: StoredFile[] = [];
    const progressUpdates: Promise<void>[] = [];
    for (const file of files) {
      const target = `${remotePath}/${file.relative}`;
      await remoteStorageService.transferDirectory(file.local, target, (progress) => {
        progressUpdates.push(reportProgress(sentBytes + progress * file.size));
      });
      sentBytes += file.size;
      remoteFiles.push({ path: target, size: file.size });
    }
    await Promise.all(progressUpdates);

    await downloadRepository.updateTorrent(
      downloadId,
      { transferring: false, transferProgress: 1 },
      { remoteFiles, moduleStorageId: storageModuleId, error: null },
    );

    invalidateStreamSource(downloadId);
    logger.info("TRANSFER", `Transfer complete: ${torrentName} -> ${remotePath}`);

    // `[]`: the library still waits for this copy (disk away, copy failed).
    const awaitsLibrary = (await downloadRepository.find(downloadId))?.libraryFiles?.length === 0;
    const shouldDeleteLocal =
      !awaitsLibrary &&
      options?.isAutoTransfer === true &&
      (await remoteStorageService.shouldDeleteLocalAfterTransfer());
    if (shouldDeleteLocal) {
      await waitUntilNoStreams(downloadId);
      unloadTorrentSession(downloadId);
      const downloadCopies = files.filter((file) => file.fromDownloads);
      for (const { local } of downloadCopies) {
        await fs.rm(local, { force: true });
        await pruneEmptyStagingParents(local);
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
