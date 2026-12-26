import { BadRequestError } from "@/shared/errors/error";

import fs from "node:fs/promises";
import path from "node:path";

export function getDownloadsRoot(): string {
  return path.resolve(process.env.DOWNLOADS_PATH || "./downloads");
}

export function getAvatarsRoot(): string {
  return path.resolve(process.env.AVATARS_PATH || path.join(getDownloadsRoot(), "..", "avatars"));
}

export function assertWithinDownloads(resolvedPath: string): void {
  const root = getDownloadsRoot();
  if (resolvedPath !== root && !resolvedPath.startsWith(root + path.sep)) {
    throw new BadRequestError("Path escapes download directory");
  }
}

type DownloadPathSource = {
  torrent?: {
    path?: string | null;
    files?: { path: string }[] | null;
  } | null;
};

/** Absolute paths of this download's files under DOWNLOADS_PATH, exactly as listed by its torrent. */
export function listDownloadOwnedFilePaths(download: DownloadPathSource): string[] {
  const files = download.torrent?.files ?? [];
  if (files.length === 0) return [];

  let storeBase: string;
  try {
    storeBase = resolveTorrentStorePath(download);
  } catch {
    return [];
  }

  const paths = new Set<string>();
  for (const file of files) {
    const relative = file.path.replace(/\\/g, "/");
    if (!relative || relative.split("/").includes("..")) continue;
    try {
      paths.add(assertWithinDownloadsPath(path.join(storeBase, relative)));
    } catch {
      // skip invalid
    }
  }
  return [...paths];
}

/** Folder holding the download: the torrent's own top folder when it has one, else its store path. */
export function resolveDownloadRootDir(download: DownloadPathSource): string {
  const storeBase = resolveTorrentStorePath(download);
  const firstFile = download.torrent?.files?.[0]?.path.replace(/\\/g, "/");
  if (!firstFile?.includes("/")) return storeBase;
  return assertWithinDownloadsPath(path.join(storeBase, firstFile.split("/")[0]));
}

/** Path of an owned file relative to the download folder (keeps pack subfolders). */
export function ownedFileRelativePath(download: DownloadPathSource, absolutePath: string): string {
  const relative = path.relative(resolveDownloadRootDir(download), path.resolve(absolutePath)).replace(/\\/g, "/");
  return relative && !relative.startsWith("..") && !path.isAbsolute(relative) ? relative : path.basename(absolutePath);
}

export async function pruneEmptyStagingParents(deletedPath: string): Promise<void> {
  const root = getDownloadsRoot();
  let dir = path.dirname(deletedPath);
  while (dir !== root && dir.startsWith(`${root}${path.sep}`)) {
    try {
      const entries = await fs.readdir(dir);
      if (entries.length > 0) break;
      await fs.rmdir(dir);
      dir = path.dirname(dir);
    } catch {
      break;
    }
  }
}

function assertWithinDownloadsPath(resolvedPath: string): string {
  assertWithinDownloads(resolvedPath);
  return resolvedPath;
}

/** `./downloads` is the downloads root, even when DOWNLOADS_PATH points elsewhere. */
function resolveRelativeTorrentStorePath(fromTorrentPath: string): string {
  const root = getDownloadsRoot();
  const fromCwd = path.resolve(fromTorrentPath);
  if (fromCwd === root || fromCwd.startsWith(`${root}${path.sep}`)) return fromCwd;

  const normalized = fromTorrentPath.replace(/\\/g, "/").replace(/^\.\//, "").replace(/\/+$/, "");
  if (normalized === "downloads") return root;

  return path.resolve(root, fromTorrentPath);
}

/** WebTorrent `client.add` path (`downloads/Title (year)`). */
export function resolveTorrentStorePath(download: DownloadPathSource): string {
  const fromTorrentPath = download.torrent?.path?.trim();
  if (fromTorrentPath) {
    const resolved = path.isAbsolute(fromTorrentPath)
      ? path.resolve(fromTorrentPath)
      : resolveRelativeTorrentStorePath(fromTorrentPath);
    return assertWithinDownloadsPath(resolved);
  }
  return getDownloadsRoot();
}

export function resolveWithinDownloads(...segments: string[]): string {
  const resolved = path.resolve(getDownloadsRoot(), ...segments);
  assertWithinDownloads(resolved);
  return resolved;
}

export function resolveWithinAvatars(...segments: string[]): string {
  const root = getAvatarsRoot();
  const resolved = path.resolve(root, ...segments);
  if (resolved !== root && !resolved.startsWith(root + path.sep)) {
    throw new BadRequestError("Path escapes avatars directory");
  }
  return resolved;
}
