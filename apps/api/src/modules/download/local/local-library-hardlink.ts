import { formatError } from "@seedarr/shared";

import { logger } from "@/shared/helpers/logger.helper";
import {
  getDownloadFolderName,
  listDownloadOwnedFilePaths,
  pruneEmptyStagingParents,
  resolveDownloadStagingPath,
} from "@/shared/helpers/path.helper";

import { downloadRepository } from "@/modules/download/download.repository";
import { getOrganizedMediaRelativePath } from "@/modules/download/paths.helper";
import { mediaRepository } from "@/modules/media/media.repository";
import { invalidateStreamSource } from "@/modules/streaming/streaming-cache.helper";
import { listSidecarSubtitlePaths, removeSidecarSubtitles } from "@/modules/subtitle/subtitle-path.helper";
import fs from "node:fs/promises";
import path from "node:path";

function hasParentSegment(p: string): boolean {
  return p.split(/[\\/]/).includes("..");
}

/** Relative path under a download root: rejects absolute, NUL and `..` segments, allows names like `foo...txt`. */
export function isUnsafeRelativePath(p: string): boolean {
  return !p || p.includes("\0") || path.isAbsolute(p) || hasParentSegment(p);
}

function assertSafePath(p: string, label: string): void {
  if (!p || p.includes("\0") || hasParentSegment(p)) {
    throw new Error(`Unsafe ${label} path: ${p}`);
  }
}

/** Restore leading `/` lost by `buildOrganizedRemotePath` when base was absolute. */
export function absoluteOrganizedPath(basePath: string, organized: string): string {
  if (path.isAbsolute(basePath) && !path.isAbsolute(organized)) {
    return path.resolve("/", organized);
  }
  return organized;
}

/**
 * Library base for this media type:
 * - typed path absolute → use it
 * - typed path relative → under HARDLINK_PATH
 * - no typed path → HARDLINK_PATH (root)
 * - nothing usable → null (hardlink off)
 */
export function resolveLibraryBase(mediaType: "movie" | "tv"): string | null {
  const rootRaw = process.env.HARDLINK_PATH?.trim() || "";
  const typed = (mediaType === "tv" ? process.env.HARDLINK_TV_PATH : process.env.HARDLINK_MOVIE_PATH)?.trim() || "";

  if (typed) {
    assertSafePath(typed, mediaType);
  }
  if (rootRaw) {
    assertSafePath(rootRaw, "HARDLINK_PATH");
    if (!path.isAbsolute(rootRaw)) {
      throw new Error(`HARDLINK_PATH must be absolute: ${rootRaw}`);
    }
  }

  let base: string | null = null;
  if (typed) {
    if (path.isAbsolute(typed)) {
      base = typed;
    } else if (rootRaw) {
      base = path.join(rootRaw, typed);
    } else {
      return null;
    }
  } else if (rootRaw) {
    base = rootRaw;
  } else {
    return null;
  }

  const resolved = path.resolve(base);
  if (!path.isAbsolute(resolved)) {
    throw new Error(`${mediaType} library path must be absolute: ${resolved}`);
  }
  if (rootRaw && typed && !path.isAbsolute(typed)) {
    const rootResolved = path.resolve(rootRaw);
    if (resolved !== rootResolved && !resolved.startsWith(rootResolved + path.sep)) {
      throw new Error(`Unsafe ${mediaType} path escapes HARDLINK_PATH: ${typed}`);
    }
  }
  return resolved;
}

/** Library roots to probe, in priority order: typed movie/tv path first, then HARDLINK_PATH root. */
export function listLibraryBaseCandidates(mediaType: "movie" | "tv"): string[] {
  const rootRaw = process.env.HARDLINK_PATH?.trim() || "";
  const typed = (mediaType === "tv" ? process.env.HARDLINK_TV_PATH : process.env.HARDLINK_MOVIE_PATH)?.trim() || "";

  const candidates: string[] = [];

  if (typed) {
    if (path.isAbsolute(typed)) {
      candidates.push(path.resolve(typed));
    } else if (rootRaw) {
      candidates.push(path.resolve(path.join(rootRaw, typed)));
    }
  }

  if (rootRaw) {
    const root = path.resolve(rootRaw);
    if (!candidates.includes(root)) {
      candidates.push(root);
    }
  }

  return candidates;
}

/** Target directory where completed downloads are hardlinked (same layout as transfer). */
export function getHardlinkTargetDir(media: {
  type: "movie" | "tv";
  title: string;
  release_date: string | null;
}): string | null {
  const basePath = resolveLibraryBase(media.type);
  if (!basePath) return null;

  const organized = getOrganizedMediaRelativePath(media, basePath);
  const targetDir = absoluteOrganizedPath(basePath, organized);
  assertSafePath(targetDir, "hardlink target");

  const resolvedTarget = path.resolve(targetDir);
  if (resolvedTarget !== basePath && !resolvedTarget.startsWith(basePath + path.sep)) {
    throw new Error(`Hardlink target escapes library root: ${resolvedTarget}`);
  }
  return resolvedTarget;
}

async function hardlinkOrCopyOnExdev(src: string, dest: string): Promise<{ exdev: boolean }> {
  if (path.resolve(src) === path.resolve(dest)) return { exdev: false };
  await fs.mkdir(path.dirname(dest), { recursive: true });
  try {
    await fs.unlink(dest);
  } catch {
    // dest may not exist
  }
  try {
    await fs.link(src, dest);
    return { exdev: false };
  } catch (err: unknown) {
    const code = (err as NodeJS.ErrnoException)?.code;
    if (code === "EXDEV") {
      logger.warn("HARDLINK", `Cross-device link unsupported (${src} -> ${dest}); copying instead`);
      await fs.copyFile(src, dest);
      return { exdev: true };
    }
    throw err;
  }
}

async function hardlinkOwnedFiles(
  ownedPaths: string[],
  stagingPath: string | null,
  targetDir: string,
): Promise<{ count: number; hasExdev: boolean }> {
  const files: { src: string; dest: string }[] = [];
  const stagingIsDir = stagingPath ? (await fs.stat(stagingPath).catch(() => null))?.isDirectory() === true : false;

  for (const src of ownedPaths) {
    const stats = await fs.stat(src).catch(() => null);
    if (!stats?.isFile()) continue;
    const relative =
      stagingIsDir && stagingPath && src.startsWith(`${stagingPath}${path.sep}`)
        ? path.relative(stagingPath, src)
        : path.basename(src);
    if (isUnsafeRelativePath(relative)) {
      throw new Error(`Unsafe relative path under download: ${relative}`);
    }
    const dest = path.join(targetDir, relative);
    if (path.resolve(src) !== path.resolve(dest)) files.push({ src, dest });

    for (const subSrc of await listSidecarSubtitlePaths(src)) {
      const subDest = path.join(targetDir, path.dirname(relative), path.basename(subSrc));
      if (path.resolve(subSrc) !== path.resolve(subDest)) files.push({ src: subSrc, dest: subDest });
    }
  }

  let hasExdev = false;
  for (const file of files) {
    const res = await hardlinkOrCopyOnExdev(file.src, file.dest);
    if (res.exdev) hasExdev = true;
  }
  return { count: files.length, hasExdev };
}

async function hardlinkTree(localPath: string, targetDir: string): Promise<{ count: number; hasExdev: boolean }> {
  const stats = await fs.stat(localPath);
  const files: { src: string; dest: string }[] = [];

  if (stats.isFile()) {
    const dest = path.join(targetDir, path.basename(localPath));
    if (path.resolve(localPath) !== path.resolve(dest)) files.push({ src: localPath, dest });
  } else {
    const entries = await fs.readdir(localPath, { withFileTypes: true, recursive: true });
    for (const entry of entries) {
      if (!entry.isFile()) continue;
      const src = path.join(entry.parentPath || localPath, entry.name);
      const relative = path.relative(localPath, src);
      if (isUnsafeRelativePath(relative)) {
        throw new Error(`Unsafe relative path under download: ${relative}`);
      }
      const dest = path.join(targetDir, relative);
      if (path.resolve(src) !== path.resolve(dest)) files.push({ src, dest });
    }
  }

  let hasExdev = false;
  for (const file of files) {
    const res = await hardlinkOrCopyOnExdev(file.src, file.dest);
    if (res.exdev) {
      hasExdev = true;
    }
  }
  return { count: files.length, hasExdev };
}

const hardlinkSuccessDownloads = new Set<string>();

function markHardlinkSuccess(downloadId: string): void {
  hardlinkSuccessDownloads.add(downloadId);
}

export function hasHardlinkSuccess(downloadId: string): boolean {
  return hardlinkSuccessDownloads.has(downloadId);
}

export function clearHardlinkSuccess(downloadId: string): void {
  hardlinkSuccessDownloads.delete(downloadId);
}

export function isHardlinkRemoveSourceEnabled(): boolean {
  const val = process.env.HARDLINK_REMOVE_SOURCE?.trim().toLowerCase();
  return val === "true" || val === "1";
}

/**
 * Optional local-library hardlink via env only (after torrent complete).
 * Staging stays under DOWNLOADS_PATH; library gets extra hardlink paths (same inode when possible).
 * Deleting staging in Seedarr removes only the download folder — library paths stay linked until removed too.
 * Returns true if hardlink succeeded without EXDEV copy fallback.
 */
export async function tryLocalLibraryHardlink(downloadId: string, torrentNameHint?: string): Promise<boolean> {
  const dl = await downloadRepository.find(downloadId);
  const mediaId = dl?.mediaId;
  if (!mediaId) return false;

  const torrentFolderName = (dl ? getDownloadFolderName(dl) : undefined) ?? torrentNameHint?.trim();
  if (!torrentFolderName) return false;

  const mediaRow = await mediaRepository.find(mediaId);
  if (!mediaRow || (mediaRow.type !== "movie" && mediaRow.type !== "tv")) return false;

  const resolvedTarget = getHardlinkTargetDir(mediaRow);
  if (!resolvedTarget) return false;

  const ownedPaths = dl ? listDownloadOwnedFilePaths(dl) : [];
  const localPath =
    (dl ? resolveDownloadStagingPath(dl) : null) ??
    resolveDownloadStagingPath({ torrent: { name: torrentFolderName } });
  if (ownedPaths.length === 0 && !localPath) return false;

  const { count, hasExdev } = dl?.torrent?.files?.length
    ? await hardlinkOwnedFiles(ownedPaths, localPath, resolvedTarget)
    : await hardlinkTree(localPath as string, resolvedTarget);
  logger.info(
    "HARDLINK",
    `Linked ${count} file(s) for "${torrentFolderName}" -> ${resolvedTarget}${hasExdev ? " (fallback to copy on EXDEV)" : ""}`,
  );
  return count > 0 && !hasExdev;
}

/** Awaitable wrapper: logs failures but does not throw (remote transfer may still run). */
export async function runLocalLibraryHardlink(downloadId: string, torrentNameHint?: string): Promise<boolean> {
  const label = torrentNameHint ?? downloadId;
  try {
    const ok = await tryLocalLibraryHardlink(downloadId, torrentNameHint);
    if (ok) {
      markHardlinkSuccess(downloadId);
    }
    return ok;
  } catch (err: unknown) {
    logger.error("HARDLINK", `Local hardlink failed for "${label}": ${formatError(err)}`);
    return false;
  }
}

export async function removeHardlinkStaging(downloadId: string, torrentNameHint?: string): Promise<void> {
  const dl = await downloadRepository.find(downloadId);
  const torrentFolderName = (dl ? getDownloadFolderName(dl) : undefined) ?? torrentNameHint?.trim();
  if (!torrentFolderName) {
    logger.warn("HARDLINK", `Cannot remove staging for download ${downloadId}: folder name not found`);
    return;
  }

  try {
    const ownedPaths = dl ? listDownloadOwnedFilePaths(dl) : [];
    if (ownedPaths.length === 0) {
      logger.warn("HARDLINK", `Cannot remove staging for download ${downloadId}: path not found`);
      return;
    }
    for (const localPath of ownedPaths) {
      await fs.rm(localPath, { recursive: true, force: true });
      await removeSidecarSubtitles(localPath);
      await pruneEmptyStagingParents(localPath);
    }
    invalidateStreamSource(downloadId);
    logger.info("HARDLINK", `Removed staging files after unload for "${torrentFolderName}"`);
  } catch (err: unknown) {
    logger.warn("HARDLINK", `Failed to remove staging files for "${torrentFolderName}": ${formatError(err)}`);
  }
}

export async function handleTorrentUnloaded(downloadId: string, torrentName?: string): Promise<void> {
  if (isHardlinkRemoveSourceEnabled() && hasHardlinkSuccess(downloadId)) {
    clearHardlinkSuccess(downloadId);
    await removeHardlinkStaging(downloadId, torrentName);
  }
}
