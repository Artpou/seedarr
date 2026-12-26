import { buildOrganizedRemotePath, extractYearFromDate } from "@seedarr/shared";

import { listDownloadOwnedFilePaths } from "@/shared/helpers/path.helper";

import type { Download, StoredFile } from "@/modules/download/download.schema";
import { filterByEpisodes, largestVideo, statStoredFile, videosOf } from "@/modules/download/stored-files.helper";
import path from "node:path";

/** Same layout as sync / hardlink / remote transfer (`Title (year)` — no season subfolder). */
export function getOrganizedMediaRelativePath(
  media: { type: "movie" | "tv"; title: string; release_date: string | null },
  basePath: string,
): string {
  return buildOrganizedRemotePath({
    basePath,
    title: media.title,
    year: extractYearFromDate(media.release_date),
    type: media.type,
    season: null,
  });
}

/** Relative path under DOWNLOADS_PATH: `Title (year)` for movies and TV. */
export function getMediaDownloadsFolder(media: {
  type: string;
  title: string;
  release_date: string | null;
}): string | null {
  if (media.type !== "movie" && media.type !== "tv") return null;
  return getOrganizedMediaRelativePath({ type: media.type, title: media.title, release_date: media.release_date }, "");
}

export type ResolvedLocalVideo = {
  filePath: string;
  fileName: string;
  size: number;
};

export type PlaybackEpisodeScope = {
  season?: number;
  episode?: number;
};

/** Largest video on this machine: the library copy first, else the downloads copy. */
export async function resolveDownloadLocalVideo(
  download: Download,
  scope?: PlaybackEpisodeScope,
): Promise<ResolvedLocalVideo | null> {
  const { season, episode } = scope ?? {};
  const wanted = season != null && episode != null ? [{ season, episode }] : (download.torrent?.tvScope?.wanted ?? []);

  for (const paths of [download.libraryFiles?.map((file) => file.path) ?? [], listDownloadOwnedFilePaths(download)]) {
    const stored = await Promise.all(paths.map(statStoredFile));
    const videos = videosOf(stored.filter((file) => file != null && file.size > 0) as StoredFile[]);
    const picked = largestVideo(filterByEpisodes(videos, wanted));
    if (picked) return { filePath: picked.path, fileName: path.basename(picked.path), size: picked.size };
  }
  return null;
}

type DownloadFileEntry = { name: string; path: string; length: number };

export type DownloadWithFiles = Download & { files?: DownloadFileEntry[] };

/** A download without torrent data lists the files it has in the library or on the server. */
export function enrichDownloadWithFiles(download: Download): DownloadWithFiles {
  if (download.torrent?.files?.length) return download;

  const stored = videosOf(download.libraryFiles?.length ? download.libraryFiles : download.remoteFiles);
  if (stored.length === 0) return download;
  const files = stored.map((file) => ({ name: path.posix.basename(file.path), path: file.path, length: file.size }));
  return { ...download, files };
}
