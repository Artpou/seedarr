import { createCache } from "@/shared/helpers/cache.helper";

/** Resolved source metadata — cacheable (no open streams/handles). */
export interface StreamSourceInfo {
  size: number;
  fileName: string;
  filePath?: string;
  remotePath?: string;
  isRemote?: boolean;
  hasTorrentFile?: boolean;
}

/** One entry per download, holding a source per requested episode. */
const sourceCache = createCache<Map<string, StreamSourceInfo>>({
  max: 100,
  ttl: 5 * 60_000,
  name: "stream-source",
});

export function getCachedStreamSource(downloadId: string, episodeKey = ""): StreamSourceInfo | undefined {
  return sourceCache.get(downloadId)?.get(episodeKey);
}

export function setCachedStreamSource(downloadId: string, info: StreamSourceInfo, episodeKey = ""): void {
  const sources = sourceCache.get(downloadId) ?? new Map<string, StreamSourceInfo>();
  sourceCache.set(downloadId, sources.set(episodeKey, info));
}

/** Drop cached source after local/remote path changes (delete, transfer, torrent complete). */
export function invalidateStreamSource(downloadId: string): void {
  sourceCache.delete(downloadId);
}
