import type { TorrentStatus } from "@seedarr/contracts";
import type { Download, TorrentInspectFile } from "@seedarr/sdk";

type StoredFile = { path: string; size: number };

type StoredSource = {
  libraryFiles?: StoredFile[] | null;
  remoteFiles?: StoredFile[] | null;
};

/** Files kept outside the downloads folder: in the local library, else on the server. */
export function getStoredFiles(download?: StoredSource | null): StoredFile[] {
  const library = download?.libraryFiles ?? [];
  return library.length > 0 ? library : (download?.remoteFiles ?? []);
}

export function isStored(download?: StoredSource | null): boolean {
  return getStoredFiles(download).length > 0;
}

export function toFileList(files: StoredFile[]): { name: string; path: string; length: number }[] {
  return files.map((file) => ({ name: file.path.split("/").pop() ?? file.path, path: file.path, length: file.size }));
}

export function hasFiles(download?: Download): boolean {
  return !!download && (!!download.torrent || isStored(download as StoredSource));
}

export function getDownloadStatus(item: {
  error?: string | null;
  libraryFiles?: StoredFile[] | null;
  remoteFiles?: StoredFile[] | null;
  torrent?: {
    done?: boolean;
    paused?: boolean;
  } | null;
}): TorrentStatus {
  if (item.error) return "failed";
  if (!item.torrent) return isStored(item) ? "completed" : "queued";
  if (item.torrent.done) return "completed";
  if (item.torrent.paused) return "paused";
  return "downloading";
}

/**
 * Extract typed torrent files from a download's opaque JSON torrent field.
 * Hono RPC doesn't preserve Drizzle's `$type<T>()` through JSON serialization,
 * so this single helper narrows the type for all consumers.
 */
export function getTorrentFiles(download: Download): TorrentInspectFile[] {
  const withFiles = download as Download & { files?: TorrentInspectFile[] };
  const files = download.torrent?.files ?? withFiles.files;
  if (!Array.isArray(files)) return [];
  return files as TorrentInspectFile[];
}

function folderOf(filePath: string): string {
  return filePath.replace(/\\/g, "/").split("/").slice(0, -1).join("/");
}

/** Folder shown on the downloads tab: library copy first, else the torrent store path. */
export function getDownloadFolder(download: Download): string {
  const libraryPath = download.libraryFiles?.[0]?.path;
  if (libraryPath) return folderOf(libraryPath);

  const store = download.torrent?.path?.replace(/\\/g, "/").replace(/\/+$/, "") ?? "";
  const firstFile = getTorrentFiles(download)[0]?.path;
  if (!firstFile) return store;

  const nested = folderOf(firstFile);
  if (!nested) return store;
  return store ? `${store}/${nested}` : nested;
}
