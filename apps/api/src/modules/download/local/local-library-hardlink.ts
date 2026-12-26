import { formatError, isSubtitleFile, isVideoFile } from "@seedarr/shared";

import { logger } from "@/shared/helpers/logger.helper";
import {
  listDownloadOwnedFilePaths,
  ownedFileRelativePath,
  pruneEmptyStagingParents,
} from "@/shared/helpers/path.helper";

import { downloadRepository } from "@/modules/download/download.repository";
import type { Download, StoredFile } from "@/modules/download/download.schema";
import { getOrganizedMediaRelativePath } from "@/modules/download/paths.helper";
import { isTransferInProgress } from "@/modules/download/remote/remote-transfer.helper";
import { statStoredFile } from "@/modules/download/stored-files.helper";
import { mediaRepository } from "@/modules/media/media.repository";
import { invalidateStreamSource } from "@/modules/streaming/streaming-cache.helper";
import { listSidecarSubtitlePaths, removeSidecarSubtitles } from "@/modules/subtitle/subtitle-path.helper";
import fs from "node:fs/promises";
import path from "node:path";
import { torrentClient } from "../webtorrent/webtorrent-manager";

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

/** Folder that must already exist for the library to be usable (an unplugged disk has none). */
function libraryMountRoot(mediaType: "movie" | "tv"): string | null {
  const typed = (mediaType === "tv" ? process.env.HARDLINK_TV_PATH : process.env.HARDLINK_MOVIE_PATH)?.trim();
  if (typed && path.isAbsolute(typed)) return path.resolve(typed);
  const root = process.env.HARDLINK_PATH?.trim();
  return root ? path.resolve(root) : null;
}

/** False when a library is configured but its disk is not reachable. */
export async function isLibraryAvailable(mediaType: "movie" | "tv"): Promise<boolean> {
  const root = libraryMountRoot(mediaType);
  if (!root) return true;
  return (await fs.stat(root).catch(() => null))?.isDirectory() === true;
}

/** Target directory where completed downloads are placed (same layout as transfer). */
function getHardlinkTargetDir(media: {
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

async function isSameFile(left: string, right: string): Promise<boolean> {
  const [a, b] = await Promise.all([fs.stat(left).catch(() => null), fs.stat(right).catch(() => null)]);
  return a != null && b != null && a.ino === b.ino && a.dev === b.dev;
}

/** Hardlink, or copy when the disk does not allow it (other volume, exFAT). Never leaves a partial `dest`. */
async function placeFile(src: string, dest: string): Promise<void> {
  if (await isSameFile(src, dest)) return;

  const partial = `${dest}.part`;
  await fs.mkdir(path.dirname(dest), { recursive: true });
  await fs.rm(partial, { force: true });
  try {
    await fs.link(src, partial);
  } catch {
    await fs.copyFile(src, partial);
  }
  await fs.rename(partial, dest);
}

type Placement = { src: string; dest: string };

/** Files of a download still present under DOWNLOADS_PATH, with their place in the library. */
async function listSourceFiles(dl: Download, targetDir: string): Promise<Placement[]> {
  const files: Placement[] = [];

  for (const src of listDownloadOwnedFilePaths(dl)) {
    if (!(await statStoredFile(src))) continue;
    const relative = ownedFileRelativePath(dl, src);
    if (isUnsafeRelativePath(relative)) throw new Error(`Unsafe relative path under download: ${relative}`);
    files.push({ src, dest: path.join(targetDir, relative) });

    for (const subtitle of await listSidecarSubtitlePaths(src)) {
      files.push({ src: subtitle, dest: path.join(targetDir, path.dirname(relative), path.basename(subtitle)) });
    }
  }

  return [...new Map(files.map((file) => [file.src, file])).values()];
}

async function describePlaced(files: string[]): Promise<StoredFile[]> {
  const stored = await Promise.all([...new Set(files)].map(statStoredFile));
  return stored.filter((file) => file != null);
}

async function resolveLibraryDownload(downloadId: string) {
  const dl = await downloadRepository.find(downloadId);
  if (!dl?.mediaId || !dl.torrent?.done) return null;

  const media = await mediaRepository.find(dl.mediaId);
  if (media?.type !== "movie" && media?.type !== "tv") return null;

  const targetDir = getHardlinkTargetDir(media);
  return targetDir ? { dl, type: media.type, targetDir } : null;
}

const pendingCopies = new Set<string>();

/** Place a completed download in the library. Stays pending (`[]`) while the library disk is away. */
export async function copyToLibrary(downloadId: string): Promise<void> {
  if (pendingCopies.has(downloadId)) return;
  pendingCopies.add(downloadId);

  try {
    const context = await resolveLibraryDownload(downloadId);
    if (!context) return;
    const { dl, type, targetDir } = context;

    if (!dl.libraryFiles?.length) await downloadRepository.update(downloadId, { libraryFiles: [] });
    if (!(await isLibraryAvailable(type))) {
      logger.warn("LIBRARY", `Library disk not available, will retry: ${targetDir}`);
      return;
    }

    const files = await listSourceFiles(dl, targetDir);
    if (files.length === 0) return;
    for (const file of files) await placeFile(file.src, file.dest);

    await downloadRepository.update(downloadId, {
      libraryFiles: await describePlaced(files.map((file) => file.dest)),
    });
    invalidateStreamSource(downloadId);
    logger.info("LIBRARY", `Placed ${files.length} file(s) in ${targetDir}`);
  } catch (err: unknown) {
    logger.error("LIBRARY", `Could not place download ${downloadId}: ${formatError(err)}`);
  } finally {
    pendingCopies.delete(downloadId);
  }
}

/** Delete the downloads copy of every file that is complete in the library, once seeding is over. */
export async function releaseDownloadSource(downloadId: string): Promise<void> {
  if (torrentClient.getActiveTorrent(downloadId) || isTransferInProgress(downloadId)) return;

  const context = await resolveLibraryDownload(downloadId);
  if (!context?.dl.libraryFiles?.length) return;
  const { dl, type, targetDir } = context;
  if (!(await isLibraryAvailable(type))) return;

  const sources = await listSourceFiles(dl, targetDir);
  const late: string[] = [];

  // Videos last: their subtitles are found by name, next to them.
  for (const { src, dest } of sources.sort((a, b) => Number(isVideoFile(a.src)) - Number(isVideoFile(b.src)))) {
    // The library may be the downloads folder itself: that file is the only copy.
    if ((await fs.realpath(src).catch(() => src)) === (await fs.realpath(dest).catch(() => dest))) continue;

    // A subtitle downloaded after the copy still has to reach the library.
    if (isSubtitleFile(src) && !(await statStoredFile(dest))) {
      await placeFile(src, dest);
      late.push(dest);
    }

    const [source, copy] = await Promise.all([statStoredFile(src), statStoredFile(dest)]);
    if (!source || !copy || source.size !== copy.size) continue;

    await fs.rm(src, { force: true });
    await pruneEmptyStagingParents(src);
    invalidateStreamSource(downloadId);
  }

  if (late.length > 0) {
    const known = dl.libraryFiles?.map((file) => file.path) ?? [];
    await downloadRepository.update(downloadId, { libraryFiles: await describePlaced([...known, ...late]) });
  }
}

/** Delete the library files of a download, with their subtitles and the folders left empty. */
export async function removeLibraryFiles(dl: Download): Promise<void> {
  const media = dl.mediaId ? await mediaRepository.find(dl.mediaId) : null;
  const base = resolveLibraryBase(media?.type === "tv" ? "tv" : "movie");

  for (const file of dl.libraryFiles ?? []) {
    if (isVideoFile(file.path)) await removeSidecarSubtitles(file.path);
    await fs.rm(file.path, { force: true });

    let dir = path.dirname(file.path);
    while (base && dir.startsWith(`${base}${path.sep}`)) {
      if ((await fs.readdir(dir).catch(() => ["keep"])).length > 0) break;
      await fs.rmdir(dir);
      dir = path.dirname(dir);
    }
  }
}

/** Catch up after a restart or once the library disk is plugged back in. */
export async function reconcileLibrary(): Promise<void> {
  for (const dl of await downloadRepository.listAll()) {
    if (!dl.libraryFiles || !dl.torrent?.done) continue;
    if (dl.libraryFiles.length === 0) await copyToLibrary(dl.id);
    await releaseDownloadSource(dl.id);
  }
}

const RECONCILE_INTERVAL_MS = 5 * 60_000;

export function scheduleLibraryReconcile(): void {
  const run = () => {
    reconcileLibrary().catch((err: unknown) => logger.error("LIBRARY", `Reconcile failed: ${formatError(err)}`));
  };
  run();
  setInterval(run, RECONCILE_INTERVAL_MS).unref();
}
