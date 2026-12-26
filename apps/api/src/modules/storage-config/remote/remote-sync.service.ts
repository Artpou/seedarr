import { filenameParse } from "@ctrl/video-filename-parser";
import type { ManualSyncInput } from "@seedarr/contracts";
import {
  buildOrganizedRemotePath,
  extractYearFromDate,
  getVideoContainer,
  isVideoFile,
  parseSeasonEpisode,
} from "@seedarr/shared";

import { BadRequestError } from "@/shared/errors/error";
import { logger } from "@/shared/helpers/logger.helper";
import { listDownloadOwnedFilePaths } from "@/shared/helpers/path.helper";

import { downloadRepository } from "@/modules/download/download.repository";
import type { Download, StoredFile } from "@/modules/download/download.schema";
import { isLibraryAvailable } from "@/modules/download/local/local-library-hardlink";
import { isTransferInProgress } from "@/modules/download/remote/remote-transfer.helper";
import { type EpisodeRef, episodeOfFile, isSameEpisode, statStoredFile } from "@/modules/download/stored-files.helper";
import { mediaRepository } from "@/modules/media/media.repository";
import { listSidecarSubtitlePaths } from "@/modules/subtitle/subtitle-path.helper";
import type { TMDBItem } from "@/modules/tmdb/tmdb.types";
import { getTmdbApiKey } from "@/modules/tmdb/tmdb-key.query";
import {
  fetchTmdbById,
  fetchTmdbByImdbId,
  searchTmdbByTitle,
  sleep,
  tmdbItemToMediaInsert,
} from "@/modules/tmdb/tmdb-resolve.helper";
import fs from "node:fs/promises";
import path from "node:path";
import { remoteStorageService, type SyncRoots } from "./remote-storage.service";

interface RemoteSyncError {
  name: string;
  path: string;
  type: "movie" | "tv";
}

export interface RemoteSyncResponse {
  synced: number;
  skipped: number;
  errors: RemoteSyncError[];
}

const BATCH_SIZE = 5;
const BATCH_DELAY_MS = 250;

const SKIP_DIRECTORY_NAMES = new Set([
  "freebox",
  "#recycle",
  "@eadir",
  "$recycle.bin",
  "system volume information",
  "lost+found",
  "tmp",
  "temp",
]);

const TMDB_ID_REGEX = /\{tmdb-(\d+)\}/i;
const IMDB_ID_REGEX = /\{imdb-(tt\d+)\}/i;
const IMDB_BARE_REGEX = /\b(tt\d{7,})\b/;

interface SyncEntry {
  name: string;
  remoteLocation: string;
  mediaType: "movie" | "tv";
  type: "file" | "directory";
  basePath: string;
}

interface TMDBMatch {
  item: TMDBItem;
  resolvedType: "movie" | "tv";
}

function isSyncableDir(name: string): boolean {
  if (!name || name === "." || name === "..") return false;
  if (name.startsWith(".")) return false;
  return !SKIP_DIRECTORY_NAMES.has(name.toLowerCase());
}

function extractTmdbId(name: string): number | null {
  const match = name.match(TMDB_ID_REGEX);
  return match ? Number.parseInt(match[1], 10) : null;
}

function extractImdbId(name: string): string | null {
  const match = name.match(IMDB_ID_REGEX) || name.match(IMDB_BARE_REGEX);
  return match ? match[1] : null;
}

function parseEntry(
  name: string,
  isTv: boolean,
): {
  title: string;
  year: number | null;
  seasons: number[];
  quality: string | null;
  language: string | null;
  container: string | null;
} {
  const parsed = filenameParse(name, isTv);

  let title = parsed.title;
  if (!title && isTv) {
    title = filenameParse(name, false).title;
  }
  if (!title) {
    title = name.replace(/[._-]/g, " ").replace(/\s+/g, " ").trim();
  }

  const year = parsed.year ? Number.parseInt(parsed.year, 10) : null;
  const seasons = isTv && "seasons" in parsed ? ((parsed.seasons as number[]) ?? []) : [];
  const quality = parsed.resolution ?? null;
  const language = parsed.languages?.[0] ?? null;
  const container = getVideoContainer(name);

  return { title, year, seasons, quality, language, container };
}

function getTmdbTitle(item: TMDBItem, type: "movie" | "tv"): string {
  return type === "movie" ? (item.title ?? item.name ?? "") : (item.name ?? item.title ?? "");
}

async function resolveTmdbMatch(name: string, mediaType: "movie" | "tv"): Promise<TMDBMatch | null> {
  const tmdbId = extractTmdbId(name);
  if (tmdbId) {
    const item = await fetchTmdbById(tmdbId, mediaType);
    if (item) return { item, resolvedType: mediaType };
  }

  const imdbId = extractImdbId(name);
  if (imdbId) {
    const found = await fetchTmdbByImdbId(imdbId);
    if (found) return { item: found.item, resolvedType: found.type };
  }

  const { title, year } = parseEntry(name, mediaType === "tv");
  if (title) {
    const item = await searchTmdbByTitle(title, year, mediaType);
    if (item) return { item, resolvedType: mediaType };
  }

  return null;
}

function organizedPath(entry: SyncEntry, tmdbItem: TMDBItem, resolvedType: "movie" | "tv", roots: SyncRoots): string {
  const releaseDate = resolvedType === "movie" ? tmdbItem.release_date : tmdbItem.first_air_date;
  const organized = buildOrganizedRemotePath({
    basePath: entry.basePath,
    title: getTmdbTitle(tmdbItem, resolvedType),
    year: extractYearFromDate(releaseDate),
    type: resolvedType,
    season: null,
  });
  return remoteStorageService.resolveOrganizedPath(roots, entry.basePath, organized);
}

async function countVideosUnder(roots: SyncRoots, dir: string, depth = 0): Promise<number> {
  if (depth > 2) return 0;
  const items = await remoteStorageService.listSyncChildren(roots, dir);
  let count = 0;
  for (const item of items) {
    if (item.type === "file" && isVideoFile(item.name)) count++;
    if (item.type === "directory") {
      count += await countVideosUnder(roots, remoteStorageService.joinSyncPath(roots, dir, item.name), depth + 1);
    }
  }
  return count;
}

async function inferSyncMediaType(
  roots: SyncRoots,
  entry: { name: string; remoteLocation: string; type: "file" | "directory" },
): Promise<"movie" | "tv"> {
  if (parseSeasonEpisode(entry.name)) return "tv";
  if (entry.type === "directory") {
    const videoCount = await countVideosUnder(roots, entry.remoteLocation);
    if (videoCount > 1) return "tv";
    const children = await remoteStorageService.listSyncChildren(roots, entry.remoteLocation);
    for (const child of children) {
      if (parseSeasonEpisode(child.name)) return "tv";
    }
  }
  return "movie";
}

async function collectEntriesWithInferredType(basePath: string, roots: SyncRoots): Promise<SyncEntry[]> {
  const base = remoteStorageService.normalizeSyncRoot(roots, basePath);
  if (!base) return [];

  const results: SyncEntry[] = [];
  try {
    const items = await remoteStorageService.listSyncChildren(roots, base);
    logger.info("REMOTE_SYNC", `shared path "${base}": ${items.length} entries (type inferred)`);

    for (const item of items) {
      const syncable =
        (item.type === "directory" && isSyncableDir(item.name)) || (item.type === "file" && isVideoFile(item.name));
      if (!syncable) continue;

      const remoteLocation = remoteStorageService.joinSyncPath(roots, base, item.name);
      const mediaType = await inferSyncMediaType(roots, {
        name: item.name,
        remoteLocation,
        type: item.type === "directory" ? "directory" : "file",
      });

      results.push({
        name: item.name,
        remoteLocation,
        mediaType,
        type: item.type === "directory" ? "directory" : "file",
        basePath: base,
      });
    }
  } catch (err) {
    logger.error("REMOTE_SYNC", `Failed to list shared directory "${base}": ${err}`);
  }
  return results;
}

async function collectEntries(basePath: string, mediaType: "movie" | "tv", roots: SyncRoots): Promise<SyncEntry[]> {
  const base = remoteStorageService.normalizeSyncRoot(roots, basePath);
  if (!base) return [];

  const results: SyncEntry[] = [];
  try {
    const items = await remoteStorageService.listSyncChildren(roots, base);
    logger.info("REMOTE_SYNC", `${mediaType} path "${base}": ${items.length} entries`);

    for (const item of items) {
      const syncable =
        (item.type === "directory" && isSyncableDir(item.name)) || (item.type === "file" && isVideoFile(item.name));
      if (!syncable) continue;

      results.push({
        name: item.name,
        remoteLocation: remoteStorageService.joinSyncPath(roots, base, item.name),
        mediaType,
        type: item.type === "directory" ? "directory" : "file",
        basePath: base,
      });
    }
  } catch (err) {
    logger.error("REMOTE_SYNC", `Failed to list ${mediaType} directory "${base}": ${err}`);
  }
  return results;
}

/** Move a loose video into `targetDir` (with its subtitles on disk) and return `files` at their new place. */
async function organizeFile(
  entry: SyncEntry,
  targetDir: string,
  roots: SyncRoots,
  files: StoredFile[],
): Promise<StoredFile[]> {
  const sidecars = roots.local ? await listSidecarSubtitlePaths(entry.remoteLocation) : [];
  const subtitles = (await Promise.all(sidecars.map(statStoredFile))).filter((file) => file != null);
  const moved = new Map<string, StoredFile>();

  for (const file of [...files, ...subtitles]) {
    const name = path.posix.basename(file.path);
    try {
      await remoteStorageService.organizeSyncFile(roots, file.path, targetDir, name);
      logger.info("REMOTE_SYNC", `Moved "${name}" → "${targetDir}"`);
      moved.set(file.path, { ...file, path: roots.local ? path.join(targetDir, name) : `${targetDir}/${name}` });
    } catch (err) {
      logger.error("REMOTE_SYNC", `Failed to organize file "${name}": ${err}`);
      moved.set(file.path, file);
    }
  }
  return [...moved.values()];
}

/** Downloads column holding the files found in a source. */
function storedField(roots: SyncRoots): "libraryFiles" | "remoteFiles" {
  return roots.local ? "libraryFiles" : "remoteFiles";
}

function isVideo(file: StoredFile): boolean {
  return isVideoFile(path.posix.basename(file.path));
}

/** Only a "not found" answer counts: a permission or read error says nothing about the file. */
async function isGone(filePath: string): Promise<boolean> {
  try {
    await fs.stat(filePath);
    return false;
  } catch (error) {
    const { code } = error as NodeJS.ErrnoException;
    return code === "ENOENT" || code === "ENOTDIR";
  }
}

/** Drop from the database what is gone from the disk or the server. Never deletes a file. */
async function cleanupMissingFiles(downloads: Download[], sources: SyncRoots[]): Promise<void> {
  const hasRemote = sources.some((roots) => !roots.local);

  for (const dl of downloads) {
    if (isTransferInProgress(dl.id)) continue;
    const media = dl.mediaId ? await mediaRepository.find(dl.mediaId) : null;
    const patch: Partial<Pick<Download, "libraryFiles" | "remoteFiles">> = {};

    if (dl.libraryFiles?.length) {
      const gone = await Promise.all(dl.libraryFiles.map((file) => isGone(file.path)));
      const present = dl.libraryFiles.filter((_, index) => !gone[index]);
      // Checked after the files: a disk unplugged during the scan looks like deleted files.
      const changed = present.length < dl.libraryFiles.length;
      if (changed && (await isLibraryAvailable(media?.type === "tv" ? "tv" : "movie"))) {
        patch.libraryFiles = present.some(isVideo) ? present : null;
      }
    }

    if (hasRemote && dl.remoteFiles?.length) {
      const present: StoredFile[] = [];
      for (const file of dl.remoteFiles) {
        if (await remoteStorageService.remotePathExists(file.path)) present.push(file);
      }
      if (present.length < dl.remoteFiles.length) patch.remoteFiles = present.some(isVideo) ? present : null;
    }

    if (Object.keys(patch).length === 0) continue;

    const next = { ...dl, ...patch };
    const downloading = dl.torrent && !dl.torrent.done;
    const downloadedGone = await Promise.all(listDownloadOwnedFilePaths(dl).map(isGone));
    if (!next.libraryFiles && !next.remoteFiles && !downloading && downloadedGone.every(Boolean)) {
      logger.info("REMOTE_SYNC", `Removing download ${dl.id}: its files are gone`);
      await downloadRepository.deleteWithProgress(dl.id);
    } else {
      await downloadRepository.update(dl.id, patch);
    }
  }
}

/** Lower-cased paths already accounted for in a source. */
function listKnownPaths(downloads: Download[], roots: SyncRoots): Set<string> {
  return new Set(
    downloads.flatMap((dl) => {
      const stored = (dl[storedField(roots)] ?? []).map((file) => file.path);
      // Without a library, the scanned folder is the downloads folder itself.
      return [...stored, ...(roots.local ? listDownloadOwnedFilePaths(dl) : [])].map((file) => file.toLowerCase());
    }),
  );
}

/** Each video with the subtitles named after it. Other subtitles follow the first video. */
function groupByVideo(files: StoredFile[]): { video: StoredFile; files: StoredFile[] }[] {
  const groups = files.filter(isVideo).map((video) => ({ video, files: [video] }));
  for (const file of files) {
    if (isVideo(file)) continue;
    const owner = groups.find(({ video }) => file.path.startsWith(video.path.replace(/\.[^./]+$/, ".")));
    (owner ?? groups[0])?.files.push(file);
  }
  return groups;
}

function episodesOf(dl: Download): EpisodeRef[] {
  const wanted = dl.torrent?.tvScope?.wanted ?? [];
  if (wanted.length > 0) return wanted;
  const paths = [...(dl.torrent?.files ?? []), ...(dl.libraryFiles ?? []), ...(dl.remoteFiles ?? [])];
  return paths.map((file) => episodeOfFile(file.path)).filter((episode) => episode != null);
}

/**
 * Record files found for a media: on the download that already holds the same film or episode,
 * else on a new download. Returns false when nothing was recorded.
 */
async function attachFiles(
  userId: string,
  mediaId: number,
  mediaType: "movie" | "tv",
  files: StoredFile[],
  roots: SyncRoots,
): Promise<boolean> {
  const field = storedField(roots);
  const rows = await downloadRepository.findByMediaId(mediaId);
  const additions = new Map<Download, StoredFile[]>();
  /** New downloads: one for a film, one per episode of a show. */
  const created = new Map<string, StoredFile[]>();
  const isFree = (dl: Download) => (!dl.torrent || dl.torrent.done) && !dl[field]?.length;

  if (mediaType === "movie") {
    const target = rows.find(isFree);
    if (target) additions.set(target, files);
    else if (rows.length === 0) created.set("", files);
  } else {
    for (const group of groupByVideo(files)) {
      const episode = episodeOfFile(group.video.path);
      const owner = rows.find((dl) =>
        episode
          ? episodesOf(dl).some((other) => isSameEpisode(other, episode))
          : dl.origin === "remote-sync" && !dl.torrent && episodesOf(dl).length === 0,
      );
      if (!owner) {
        const key = episode ? `${episode.season}-${episode.episode}` : "";
        created.set(key, [...(created.get(key) ?? []), ...group.files]);
        continue;
      }
      const held = (owner[field] ?? []).filter(isVideo);
      // A second copy of an episode the download already holds is left alone.
      if (episode && held.some((file) => isSameEpisode(episodeOfFile(file.path), episode))) continue;
      additions.set(owner, [...(additions.get(owner) ?? []), ...group.files]);
    }
  }

  const moduleStorageId = roots.local ? undefined : roots.storageModuleId;
  for (const [dl, added] of additions) {
    await downloadRepository.update(dl.id, {
      [field]: [...(dl[field] ?? []), ...added],
      ...(moduleStorageId ? { moduleStorageId } : {}),
    });
  }

  for (const added of created.values()) {
    const name = path.posix.basename(added.find(isVideo)?.path ?? added[0].path);
    const { quality, language, container } = parseEntry(name, mediaType === "tv");
    await downloadRepository.insert({
      userId,
      mediaId,
      origin: "remote-sync",
      quality,
      language,
      container,
      [field]: added,
      moduleStorageId,
      size: added.filter(isVideo).reduce((sum, file) => sum + file.size, 0) || null,
      torrent: null,
    });
  }

  return additions.size > 0 || created.size > 0;
}

/** Sources that can be scanned right now. */
async function listReachableSources(): Promise<SyncRoots[]> {
  const sources = await remoteStorageService.listSyncSources();
  const reachable: SyncRoots[] = [];

  for (const roots of sources) {
    const available = roots.local
      ? (await isLibraryAvailable("movie")) && (await isLibraryAvailable("tv"))
      : await remoteStorageService.isAvailable();
    if (available) reachable.push(roots);
    else logger.warn("REMOTE_SYNC", `${roots.local ? "Library disk" : "Remote storage"} is not reachable, skipped`);
  }

  if (reachable.length === 0) {
    throw new BadRequestError(
      sources.some((roots) => !roots.local) ? "Remote storage server is unavailable" : "Library disk is not connected",
    );
  }
  return reachable;
}

async function listEntries(roots: SyncRoots): Promise<SyncEntry[]> {
  const entries: SyncEntry[] = [];
  if (roots.moviePath && roots.moviePath === roots.tvPath) {
    entries.push(...(await collectEntriesWithInferredType(roots.moviePath, roots)));
  } else {
    if (roots.moviePath) entries.push(...(await collectEntries(roots.moviePath, "movie", roots)));
    if (roots.tvPath) entries.push(...(await collectEntries(roots.tvPath, "tv", roots)));
  }
  return [...new Map(entries.map((entry) => [entry.remoteLocation.toLowerCase(), entry])).values()];
}

export async function runRemoteSync(userId: string): Promise<RemoteSyncResponse> {
  const apiKey = await getTmdbApiKey();
  if (!apiKey) {
    throw new BadRequestError("TMDB API key is required for synchronization. Configure it in Settings > Modules.");
  }

  const sources = await listReachableSources();
  await cleanupMissingFiles(await downloadRepository.listAll(), sources);

  const result: RemoteSyncResponse = { synced: 0, skipped: 0, errors: [] };

  for (const roots of sources) {
    logger.info("REMOTE_SYNC", `Scanning library (movies="${roots.moviePath}", tv="${roots.tvPath}")`);
    const entries = await listEntries(roots);

    // One at a time: two entries of the same show must not create two downloads.
    for (const [index, entry] of entries.entries()) {
      try {
        const outcome = await processEntry(entry, userId, roots);
        if (outcome === "not_found") {
          result.errors.push({ name: entry.name, path: entry.remoteLocation, type: entry.mediaType });
        } else {
          result[outcome]++;
        }
      } catch (error) {
        logger.error("REMOTE_SYNC", `Error processing "${entry.name}": ${error}`);
        result.errors.push({ name: entry.name, path: entry.remoteLocation, type: entry.mediaType });
      }
      if ((index + 1) % BATCH_SIZE === 0) await sleep(BATCH_DELAY_MS);
    }
  }

  logger.info(
    "REMOTE_SYNC",
    `Completed: ${result.synced} synced, ${result.skipped} skipped, ${result.errors.length} errors`,
  );
  return result;
}

async function processEntry(
  entry: SyncEntry,
  userId: string,
  roots: SyncRoots,
): Promise<"synced" | "skipped" | "not_found"> {
  const known = listKnownPaths(await downloadRepository.listAll(), roots);
  const files = await remoteStorageService.listSyncFiles(roots, entry.remoteLocation);
  const unknown = groupByVideo(files).filter(({ video }) => !known.has(video.path.toLowerCase()));
  if (unknown.length === 0) return "skipped";

  const match = await resolveTmdbMatch(entry.name, entry.mediaType);
  if (!match?.item?.id) return "not_found";

  const { item: tmdbItem, resolvedType } = match;
  await mediaRepository.upsert(tmdbItemToMediaInsert(tmdbItem, resolvedType));

  let found = unknown.flatMap((group) => group.files);
  // A loose video in the library root moves into its `Title (year)` folder first.
  if (entry.type === "file") {
    found = await organizeFile(entry, organizedPath(entry, tmdbItem, resolvedType, roots), roots, found);
  }

  return (await attachFiles(userId, tmdbItem.id, resolvedType, found, roots)) ? "synced" : "skipped";
}

/** The source a path belongs to: the local library when the path is under it, else the first one. */
function findSource(sources: SyncRoots[], location: string): SyncRoots {
  const local = sources.find(
    (roots) =>
      roots.local &&
      [roots.moviePath, roots.tvPath].some((root) => root && location.startsWith(`${path.resolve(root)}${path.sep}`)),
  );
  return local ?? sources[0];
}

export async function runManualSync(userId: string, input: ManualSyncInput): Promise<{ success: true }> {
  const apiKey = await getTmdbApiKey();
  if (!apiKey) throw new BadRequestError("TMDB API key is required");

  const tmdbItem = await fetchTmdbById(input.mediaId, input.type);
  if (!tmdbItem) throw new BadRequestError("Could not find media on TMDB");

  const roots = findSource(await listReachableSources(), input.remotePath);
  await mediaRepository.upsert(tmdbItemToMediaInsert(tmdbItem, input.type));

  const configuredBase = input.type === "tv" ? roots.tvPath : roots.moviePath;
  const name = path.basename(input.remotePath.replace(/\\/g, "/"));
  const entry: SyncEntry = {
    name,
    remoteLocation: input.remotePath,
    mediaType: input.type,
    type: isVideoFile(name) ? "file" : "directory",
    basePath: remoteStorageService.normalizeSyncRoot(roots, configuredBase),
  };

  let files = await remoteStorageService.listSyncFiles(roots, entry.remoteLocation);
  if (!files.some(isVideo)) throw new BadRequestError("No video file found at this path");

  if (entry.type === "file") {
    files = await organizeFile(entry, organizedPath(entry, tmdbItem, input.type, roots), roots, files);
  }

  const known = listKnownPaths(await downloadRepository.findByMediaId(input.mediaId), roots);
  const unknown = files.filter((file) => !known.has(file.path.toLowerCase()));
  if (unknown.some(isVideo)) await attachFiles(userId, input.mediaId, input.type, unknown, roots);

  return { success: true };
}
