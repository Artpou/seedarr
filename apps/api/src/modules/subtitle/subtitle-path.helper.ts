import { isSubtitleFile, isVideoFile } from "@seedarr/shared";

import { getDownloadsRoot, listDownloadOwnedFilePaths, resolveDownloadRootDir } from "@/shared/helpers/path.helper";

import type { Download } from "@/modules/download/download.schema";
import { type PlaybackEpisodeScope, resolveDownloadLocalVideo } from "@/modules/download/paths.helper";
import { commonDirectory, episodeOfFile, isSameEpisode, videosOf } from "@/modules/download/stored-files.helper";
import fs from "node:fs/promises";
import * as path from "node:path";

/** Strip accidental `downloads/` prefix and normalize slashes (torrent + request paths). */
export function normalizeSubtitleRelativePath(rawFilePath: string): string {
  let filePath = rawFilePath.replace(/\\/g, "/").trim();
  try {
    filePath = decodeURIComponent(filePath);
  } catch {
    // already decoded (Hono path param)
  }
  if (filePath.startsWith("downloads/")) {
    filePath = filePath.slice("downloads/".length);
  }
  return filePath;
}

function subtitleMatchesVideo(subtitleName: string, videoBase: string): boolean {
  const subBase = subtitleName.replace(/\.(srt|vtt|ass|ssa)$/i, "");
  return subBase === videoBase || subBase.startsWith(`${videoBase}.`);
}

/** Sidecar subtitle files next to a video. */
export async function listSidecarSubtitlePaths(videoPath: string): Promise<string[]> {
  const dir = path.dirname(videoPath);
  const videoBase = path.basename(videoPath, path.extname(videoPath));
  let entries: string[];
  try {
    entries = await fs.readdir(dir);
  } catch {
    return [];
  }
  return entries
    .filter((name) => isSubtitleFile(name) && subtitleMatchesVideo(name, videoBase))
    .map((name) => path.join(dir, name));
}

/** Delete sidecar subtitles that belong to a single video file (downloads root or same folder). */
export async function removeSidecarSubtitles(videoPath: string): Promise<void> {
  await Promise.all((await listSidecarSubtitlePaths(videoPath)).map((filePath) => fs.rm(filePath, { force: true })));
}

type SubtitleEntry = { filePath: string; relativePath: string };

/** Subtitles of a download: its own files, plus those sitting next to its videos. */
async function listSubtitleEntries(download: Download): Promise<SubtitleEntry[]> {
  const library = (download.libraryFiles ?? []).map((file) => file.path);
  const owned = listDownloadOwnedFilePaths(download);
  const libraryRoot = commonDirectory(videosOf(download.libraryFiles).map((file) => path.dirname(file.path)));
  const groups = [
    { files: library, root: libraryRoot },
    { files: owned, root: owned.length > 0 ? resolveDownloadRootDir(download) : "" },
  ];
  const entries = new Map<string, SubtitleEntry>();

  for (const { files, root } of groups) {
    const candidates = files.filter(isSubtitleFile);
    for (const video of files.filter((file) => isVideoFile(path.basename(file)))) {
      const dir = path.dirname(video);
      const names = await fs.readdir(dir).catch(() => []);
      // Any subtitle is ours when the folder holds no other video.
      const alone = dir !== getDownloadsRoot() && names.filter((name) => isVideoFile(name)).length === 1;
      candidates.push(...(await listSidecarSubtitlePaths(video)));
      if (alone) candidates.push(...names.filter(isSubtitleFile).map((name) => path.join(dir, name)));
    }

    for (const filePath of candidates) {
      const relativePath = path.relative(root || path.dirname(filePath), filePath).replace(/\\/g, "/");
      if (entries.has(relativePath)) continue;
      if (await fs.stat(filePath).catch(() => null)) entries.set(relativePath, { filePath, relativePath });
    }
  }

  return [...entries.values()];
}

/** Match a requested path (possibly prefixed by the torrent folder) to one of the download's subtitles. */
export async function findSubtitleFile(download: Download, rawFilePath: string): Promise<string | null> {
  const requested = normalizeSubtitleRelativePath(rawFilePath);
  if (requested.split("/").includes("..") || path.isAbsolute(requested)) return null;

  const entries = await listSubtitleEntries(download);
  const [match] = entries
    .filter((entry) => requested === entry.relativePath || requested.endsWith(`/${entry.relativePath}`))
    .sort((a, b) => b.relativePath.length - a.relativePath.length);
  return match?.filePath ?? null;
}

/** Relative subtitle paths, restricted to one episode when asked. */
export async function listExternalSubtitlePaths(download: Download, scope?: PlaybackEpisodeScope): Promise<string[]> {
  const paths = (await listSubtitleEntries(download)).map((entry) => entry.relativePath);
  const { season, episode } = scope ?? {};
  if (season == null || episode == null) return paths;

  const video = await resolveDownloadLocalVideo(download, scope);
  if (!video) return [];
  const videoBase = path.basename(video.fileName, path.extname(video.fileName));

  return paths.filter((relativePath) => {
    const parsed = episodeOfFile(relativePath);
    return parsed
      ? isSameEpisode(parsed, { season, episode })
      : subtitleMatchesVideo(path.basename(relativePath), videoBase);
  });
}
