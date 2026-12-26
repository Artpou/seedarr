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
    name?: string | null;
    path?: string | null;
    files?: { path: string }[] | null;
  } | null;
  remoteLocation?: string | null;
};

/** Local folder under DOWNLOADS_PATH: torrent name, or remoteLocation basename when torrent was cleared. */
export function getDownloadFolderName(download: DownloadPathSource): string | undefined {
  const fromTorrent = download.torrent?.name?.trim();
  if (fromTorrent) return fromTorrent;

  const remote = download.remoteLocation?.trim().replace(/\/+$/, "");
  if (!remote) return undefined;

  return remote.split("/").pop()?.trim() || undefined;
}

/** Absolute paths of files that belong to this download (torrent files, else staging). */
export function listDownloadOwnedFilePaths(download: DownloadPathSource): string[] {
  const torrent = download.torrent;
  if (torrent?.files?.length) {
    let storeBase: string;
    try {
      storeBase = resolveTorrentStorePath(download);
    } catch {
      return [];
    }
    const paths: string[] = [];
    for (const file of torrent.files) {
      const relative = file.path.replace(/\\/g, "/");
      if (!relative || relative.split("/").includes("..")) continue;
      try {
        paths.push(assertWithinDownloadsPath(path.join(storeBase, relative)));
      } catch {
        // skip invalid
      }
    }
    return paths;
  }

  const staging = resolveDownloadStagingPath(download);
  return staging ? [staging] : [];
}

/** Paths to remove on disk when deleting a local torrent (most specific first). */
export function collectDownloadDeletePaths(download: DownloadPathSource): string[] {
  return [...new Set(listDownloadOwnedFilePaths(download))].sort((a, b) => b.length - a.length);
}

/** Path of an owned file relative to the download staging folder (keeps pack subfolders). */
export function ownedFileRelativePath(download: DownloadPathSource, absolutePath: string): string {
  const staging = resolveDownloadStagingPath(download);
  if (staging) {
    const relative = path.relative(path.resolve(staging), path.resolve(absolutePath)).replace(/\\/g, "/");
    if (relative && !relative.startsWith("..") && !path.isAbsolute(relative)) return relative;
  }
  return path.basename(absolutePath);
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

export function resolveDownloadStagingPath(download: DownloadPathSource): string | null {
  const torrent = download.torrent;
  if (torrent) {
    const downloadsRoot = getDownloadsRoot();
    let storeBase: string;
    try {
      storeBase = resolveTorrentStorePath(download);
    } catch {
      storeBase = "";
    }
    const withinDownloads = storeBase === downloadsRoot || storeBase.startsWith(`${downloadsRoot}${path.sep}`);
    if (withinDownloads) {
      const firstFilePath = torrent.files?.[0]?.path?.replace(/\\/g, "/");
      if (firstFilePath?.includes("/")) {
        const topSegment = firstFilePath.split("/")[0];
        if (topSegment) {
          const diskRoot = path.join(storeBase, topSegment);
          try {
            assertWithinDownloads(diskRoot);
            return diskRoot;
          } catch {
            return null;
          }
        }
      }

      const name = torrent.name?.trim();
      if (name) {
        const diskRoot = path.basename(storeBase) === name ? storeBase : path.join(storeBase, name);
        try {
          assertWithinDownloads(diskRoot);
          return diskRoot;
        } catch {
          return null;
        }
      }
    }
  }

  const localRemote = resolveLocalLibraryPath(download.remoteLocation);
  if (localRemote) return localRemote;

  const folderName = getDownloadFolderName(download);
  if (!folderName) return null;

  try {
    return resolveWithinDownloads(folderName);
  } catch {
    return null;
  }
}

export function resolveWithinDownloads(...segments: string[]): string {
  const resolved = path.resolve(getDownloadsRoot(), ...segments);
  assertWithinDownloads(resolved);
  return resolved;
}

/** Absolute path when remoteLocation points at a local library folder (downloads or HARDLINK_*). */
export function resolveLocalLibraryPath(remoteLocation: string | null | undefined): string | null {
  if (!remoteLocation?.trim()) return null;
  const resolved = path.resolve(remoteLocation.trim().replace(/\/+$/, ""));

  const roots = new Set<string>([path.resolve(getDownloadsRoot())]);
  const hardlinkRoot = process.env.HARDLINK_PATH?.trim();
  if (hardlinkRoot && path.isAbsolute(hardlinkRoot)) {
    roots.add(path.resolve(hardlinkRoot));
  }
  for (const typed of [process.env.HARDLINK_MOVIE_PATH?.trim(), process.env.HARDLINK_TV_PATH?.trim()]) {
    if (!typed) continue;
    if (path.isAbsolute(typed)) roots.add(path.resolve(typed));
    else if (hardlinkRoot && path.isAbsolute(hardlinkRoot)) roots.add(path.resolve(hardlinkRoot, typed));
  }

  for (const root of roots) {
    if (resolved === root || resolved.startsWith(`${root}${path.sep}`)) {
      return resolved;
    }
  }
  return null;
}

export async function removeLocalLibraryPath(remoteLocation: string | null | undefined): Promise<boolean> {
  const localPath = resolveLocalLibraryPath(remoteLocation);
  if (!localPath) return false;
  await fs.rm(localPath, { recursive: true, force: true });
  return true;
}

export function resolveWithinAvatars(...segments: string[]): string {
  const root = getAvatarsRoot();
  const resolved = path.resolve(root, ...segments);
  if (resolved !== root && !resolved.startsWith(root + path.sep)) {
    throw new BadRequestError("Path escapes avatars directory");
  }
  return resolved;
}
