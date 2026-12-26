import { formatError } from "@seedarr/shared";

import { NotFoundError, UnauthorizedError } from "@/shared/errors/error";
import { verifyToken } from "@/shared/helpers/crypto.helper";
import { logger } from "@/shared/helpers/logger.helper";

import { downloadRepository } from "@/modules/download/download.repository";
import type { Download } from "@/modules/download/download.schema";
import { resolveDownloadLocalVideo } from "@/modules/download/paths.helper";
import { largestVideo } from "@/modules/download/stored-files.helper";
import { remoteStorageService } from "@/modules/storage-config/remote/remote-storage.service";
import fs from "node:fs/promises";
import path from "node:path";

export type DownloadableFile = {
  fileName: string;
  size: number;
  filePath?: string;
  remotePath?: string;
};

export function assertDownloadFileToken(token: string, downloadId: string): { userId: string } {
  const payload = verifyToken<{ downloadId: string; userId: string }>(token);
  if (!payload || payload.downloadId !== downloadId || typeof payload.userId !== "string") {
    logger.warn("DOWNLOAD", `Invalid file download token for download ${downloadId}`);
    throw new UnauthorizedError("Invalid or expired download token");
  }
  return { userId: payload.userId };
}

/** Verify the server copy is still there and readable. */
async function resolveReadableRemoteFile(item: Download): Promise<DownloadableFile | null> {
  const video = largestVideo(item.remoteFiles);
  if (!video) return null;

  try {
    const [found] = await remoteStorageService.listFiles(video.path);
    if (!found?.length) return null;
    return { fileName: path.posix.basename(video.path), size: found.length, remotePath: video.path };
  } catch (error) {
    logger.warn("DOWNLOAD", `Remote file verify failed for ${item.id}: ${formatError(error)}`);
    return null;
  }
}

/** Resolve a downloadable attachment by id: the local copy, else the server copy. */
export async function getDownloadableFile(id: string): Promise<DownloadableFile> {
  const item = await downloadRepository.get(id);

  const local = await resolveDownloadLocalVideo(item);
  if (local && local.size > 0) return { fileName: local.fileName, size: local.size, filePath: local.filePath };

  const remote = await resolveReadableRemoteFile(item);
  if (remote) return remote;

  throw new NotFoundError("Downloadable file");
}

/** Open a readable stream for a resolved downloadable file (local or remote). */
export async function openDownloadableReadStream(
  file: DownloadableFile,
): Promise<{ stream: NodeJS.ReadableStream; cleanup?: () => void }> {
  if (file.filePath) {
    const fsSync = await import("node:fs");
    return { stream: fsSync.createReadStream(file.filePath) };
  }
  if (!file.remotePath) throw new NotFoundError("Downloadable file");
  const remote = await remoteStorageService.createReadStream(file.remotePath);
  if (!remote) throw new NotFoundError("Downloadable file");
  return { stream: remote.stream as NodeJS.ReadableStream, cleanup: remote.cleanup };
}

export interface LocalDiskSpace {
  used: number;
  total: number;
}

/** Disk usage for the filesystem that contains `dirPath` (creates the dir if missing). */
export async function getLocalDiskSpace(dirPath: string): Promise<LocalDiskSpace | null> {
  try {
    await fs.mkdir(dirPath, { recursive: true });
    const resolved = path.resolve(dirPath);
    const stats = await fs.statfs(resolved);
    const total = stats.blocks * stats.bsize;
    const free = stats.bavail * stats.bsize;
    return { used: Math.max(0, total - free), total };
  } catch {
    return null;
  }
}
