import { isVideoFile, parseSeasonEpisode } from "@seedarr/shared";

import type { StoredFile } from "@/modules/download/download.schema";
import fs from "node:fs/promises";
import path from "node:path";

export type EpisodeRef = { season: number; episode: number };

export function episodeOfFile(filePath: string): EpisodeRef | null {
  return parseSeasonEpisode(path.posix.basename(filePath)) ?? parseSeasonEpisode(filePath);
}

export function isSameEpisode(left: EpisodeRef | null, right: EpisodeRef): boolean {
  return left?.season === right.season && left?.episode === right.episode;
}

/** Keep the files of the wanted episodes. Files whose names say nothing are kept when none can be told apart. */
export function filterByEpisodes<T extends { path: string }>(files: T[], wanted: EpisodeRef[]): T[] {
  if (wanted.length === 0) return files;
  const matches = files.filter((file) => wanted.some((episode) => isSameEpisode(episodeOfFile(file.path), episode)));
  if (matches.length > 0) return matches;
  return files.some((file) => episodeOfFile(file.path)) ? [] : files;
}

export function videosOf(files: StoredFile[] | null | undefined): StoredFile[] {
  return (files ?? []).filter((file) => isVideoFile(path.posix.basename(file.path)));
}

export function largestVideo(files: StoredFile[] | null | undefined): StoredFile | null {
  return videosOf(files).sort((a, b) => b.size - a.size)[0] ?? null;
}

export async function statStoredFile(filePath: string): Promise<StoredFile | null> {
  const stats = await fs.stat(filePath).catch(() => null);
  return stats?.isFile() ? { path: filePath, size: stats.size } : null;
}

/** Deepest folder containing all the given folders (absolute or remote paths). */
export function commonDirectory(directories: string[]): string {
  const [first = [], ...rest] = directories.map((dir) => dir.split("/"));
  let length = first.length;
  for (const parts of rest) {
    let index = 0;
    while (index < length && parts[index] === first[index]) index++;
    length = index;
  }
  return first.slice(0, length).join("/");
}
