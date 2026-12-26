import { formatError } from "@seedarr/shared";
import type WebTorrent from "webtorrent";

import { logger } from "@/shared/helpers/logger.helper";
import { resolveTorrentStorePath } from "@/shared/helpers/path.helper";

import { downloadRepository } from "@/modules/download/download.repository";
import type { TorrentLiveData, TvScope } from "@/modules/download/download.schema";
import { invalidateStreamSource } from "@/modules/streaming/streaming-cache.helper";
import { handleDownloadComplete } from "../download-complete.helper";
import { applyTorrentFilePolicy } from "../download-tv-scope.helper";
import { releaseDownloadSource } from "../local/local-library-hardlink";
import { extractTorrentLiveData } from "./webtorrent.service";
import { torrentClient } from "./webtorrent-manager";

const SYNC_THROTTLE_MS = 1_000;
const HEALTH_CHECK_INTERVAL_MS = 60_000;
/** Minutes to seed after download completes before unloading from WebTorrent. -1 = keep forever. */
const SEED_AFTER_COMPLETE_MINUTES = Number.parseInt(process.env.SEED_AFTER_COMPLETE_MINUTES ?? "5", 10);

const lastSyncTimestamps = new Map<string, number>();
const handlersAttached = new Set<string>();
/** Latest selective scope passed to setupTorrentHandlers (survives early-return re-entry). */
const latestTvScopeByDownload = new Map<string, TvScope | null | undefined>();
let healthCheckTimer: ReturnType<typeof setInterval> | null = null;
/** Completed torrents still within their seeding time: `scheduleUnload` unloads them. */
const seedingTorrents = new WeakSet<WebTorrent.Torrent>();

function reapplyFilePolicyFromDb(torrent: WebTorrent.Torrent, downloadId: string): void {
  if (torrentClient.isDestroying(downloadId) || !torrent.ready) return;
  void downloadRepository.find(downloadId).then((dl) => {
    if (!dl?.torrent || torrentClient.isDestroying(downloadId) || !torrent.ready) return;
    const tvScope = dl.torrent.tvScope;
    // Never select-all from async DB reapply — a missing/null scope would undo selective TV downloads.
    if (!tvScope?.wanted?.length) {
      logger.debug("WEBTORRENT", `Skip DB file-policy reapply for ${downloadId}: no wanted tvScope`);
      return;
    }
    try {
      applyTorrentFilePolicy(torrent, tvScope);
    } catch (err) {
      logger.warn("WEBTORRENT", `File selection reapply failed for ${downloadId}: ${formatError(err)}`);
    }
  });
}

export function setupTorrentHandlers(
  torrent: WebTorrent.Torrent,
  downloadId: string,
  options?: { tvScope?: TvScope | null },
): void {
  if (options && "tvScope" in options) {
    latestTvScopeByDownload.set(downloadId, options.tvScope);
  }

  const applyProvidedScope = (): void => {
    // Prefer the latest scope (restore → start may re-enter with a better wanted list).
    const tvScope = latestTvScopeByDownload.has(downloadId)
      ? latestTvScopeByDownload.get(downloadId)
      : options?.tvScope;
    // Only re-apply when we have an explicit wanted list. Null/undefined must not select-all.
    if (!tvScope?.wanted?.length) return;
    try {
      applyTorrentFilePolicy(torrent, tvScope);
    } catch (err) {
      logger.warn("WEBTORRENT", `File selection on ready failed for ${downloadId}: ${formatError(err)}`);
    }
  };

  if (torrent.ready) {
    torrentClient.setActiveTorrent(downloadId, torrent);
  }

  // Always (re)apply a selective scope even if handlers were already attached (e.g. restore then start).
  if (handlersAttached.has(downloadId)) {
    if (torrent.ready) applyProvidedScope();
    return;
  }
  handlersAttached.add(downloadId);

  const syncDb = async (force: boolean, extraFields?: Partial<TorrentLiveData>) => {
    if (torrentClient.isDestroying(downloadId)) return;

    if (!force) {
      const lastSync = lastSyncTimestamps.get(downloadId) ?? 0;
      if (Date.now() - lastSync < SYNC_THROTTLE_MS) return;
    }

    lastSyncTimestamps.set(downloadId, Date.now());

    await downloadRepository.updateTorrent(downloadId, (current) => {
      const tvScope = current?.torrent?.tvScope;
      const liveData = extractTorrentLiveData(torrent, { tvScope });
      if (current?.torrent?.paused && extraFields?.paused !== false) {
        liveData.paused = true;
        liveData.downloadSpeed = 0;
        liveData.uploadSpeed = 0;
      }
      if (current?.torrent?.path) liveData.path = current.torrent.path;
      if (current?.torrent?.name) liveData.name = current.torrent.name;
      return { ...liveData, ...extraFields };
    });
  };

  torrent.on("ready", () => {
    logger.info("WEBTORRENT", `Ready: ${torrent.name}`);
    torrentClient.setActiveTorrent(downloadId, torrent);
    applyProvidedScope();
    // Best-effort backup if tvScope was persisted after attach.
    reapplyFilePolicyFromDb(torrent, downloadId);
    syncDb(true).catch((err) => logger.error("WEBTORRENT", `syncDb error on ready: ${err}`));
  });

  torrent.on("download", () => {
    syncDb(false).catch((err) => logger.error("WEBTORRENT", `syncDb error on download: ${err}`));
  });

  torrent.on("done", async () => {
    try {
      logger.info("WEBTORRENT", `Completed: ${torrent.name}`);
      invalidateStreamSource(downloadId);
      await syncDb(true, { done: true });

      const dl = await downloadRepository.find(downloadId);
      const torrentFolderName = dl?.torrent?.name || torrent.name;
      if (!torrentFolderName) {
        logger.warn("WEBTORRENT", `Completed download ${downloadId} has no folder name; skipping post-complete hooks`);
        return;
      }

      await handleDownloadComplete(downloadId, {
        torrentName: torrentFolderName,
        scheduleUnload,
      });
    } catch (err) {
      logger.error("WEBTORRENT", `Error in done handler for "${torrent.name}": ${err}`);
    }
  });

  torrent.on("error", async (err) => {
    try {
      if (torrentClient.isDestroying(downloadId)) return;
      const message = formatError(err);
      logger.error("WEBTORRENT", `Error on "${torrent.name || downloadId}": ${message}`);
      await downloadRepository.update(downloadId, { error: message });
      await syncDb(true);
    } catch (handlerErr) {
      logger.error("WEBTORRENT", `Error in error handler for "${downloadId}": ${handlerErr}`);
    }
  });

  if (torrent.ready) {
    torrentClient.setActiveTorrent(downloadId, torrent);
    applyProvidedScope();
    reapplyFilePolicyFromDb(torrent, downloadId);
    syncDb(true);
  }
}

/**
 * After a torrent completes, seed briefly then unload from memory.
 * Files stay on disk — only the WebTorrent peer session is torn down.
 * Disabled when SEED_AFTER_COMPLETE_MINUTES < 0.
 */
function scheduleUnload(downloadId: string): void {
  if (SEED_AFTER_COMPLETE_MINUTES < 0) return;

  const delayMs = SEED_AFTER_COMPLETE_MINUTES * 60_000;
  const seeding = torrentClient.getActiveTorrent(downloadId);
  if (seeding) seedingTorrents.add(seeding);
  const timer = setTimeout(() => {
    if (torrentClient.isDestroying(downloadId)) return;
    const current = torrentClient.getActiveTorrent(downloadId);
    if (!current || !current.done) return;

    torrentClient.markDestroying(downloadId);
    try {
      current.destroy({ destroyStore: false }, () => {
        torrentClient.deleteActiveTorrent(downloadId);
        torrentClient.unmarkDestroying(downloadId);
        clearHandlersForDownload(downloadId);
        logger.info("WEBTORRENT", `Unloaded completed torrent: ${current.name}`);
        releaseDownloadSource(downloadId).catch((err) => {
          logger.warn("LIBRARY", `Error cleaning up the downloads copy: ${formatError(err)}`);
        });
      });
    } catch {
      torrentClient.unmarkDestroying(downloadId);
    }
  }, delayMs);
  timer.unref();
}

export async function restoreActiveTorrents(): Promise<void> {
  const downloads = await downloadRepository.listAll();
  const activeDownloads = downloads.filter(
    (item) => item.torrent && !item.torrent.done && !item.torrent.paused && item.torrent.magnetURI,
  );

  if (activeDownloads.length === 0) {
    startHealthCheck();
    return;
  }

  logger.info("WEBTORRENT", `Restoring ${activeDownloads.length} torrent(s)...`);

  const results = await Promise.allSettled(
    activeDownloads.map(async (item) => {
      if (!item.torrent?.magnetURI) return;
      const storePath = resolveTorrentStorePath(item);
      const tvScope = item.torrent.tvScope;
      const restored = await torrentClient.attachTorrent(
        item.id,
        item.torrent.magnetURI,
        item.torrent.infoHash,
        storePath,
        (t) => applyTorrentFilePolicy(t, tvScope, { selectAllIfEmpty: true }),
      );
      setupTorrentHandlers(restored, item.id, { tvScope });
      reannounce(restored);
      logger.debug("WEBTORRENT", `Restored: ${restored.name}`);
    }),
  );

  const failures = results.filter((r) => r.status === "rejected");
  if (failures.length > 0) {
    logger.warn("WEBTORRENT", `Failed to restore ${failures.length}/${activeDownloads.length} torrent(s)`);
  }

  startHealthCheck();
}

/** Force trackers to reannounce to find fresh peers. */
function reannounce(torrent: WebTorrent.Torrent): void {
  try {
    if (torrent.done) return;
    const discovery = (torrent as unknown as { discovery?: { tracker?: { update(): void } } }).discovery;
    discovery?.tracker?.update();
  } catch {
    // Non-critical — tracker reconnect is best-effort
  }
}

/**
 * Periodic health check: reannounce stale torrents (0 peers / 0 speed)
 * and unload completed torrents still held in memory.
 */
function startHealthCheck(): void {
  if (healthCheckTimer) return;

  healthCheckTimer = setInterval(() => {
    for (const torrent of torrentClient.getAllTorrents()) {
      if (torrent.paused) continue;

      if (torrent.done) {
        if (SEED_AFTER_COMPLETE_MINUTES < 0 || seedingTorrents.has(torrent)) continue;
        logger.debug("WEBTORRENT", `Unloading lingering completed torrent: ${torrent.name}`);
        try {
          const ids = torrentClient.detachTorrent(torrent);
          torrent.destroy({ destroyStore: false }, () => {
            for (const id of ids) {
              releaseDownloadSource(id).catch((err) => {
                logger.warn("LIBRARY", `Error cleaning up the downloads copy: ${formatError(err)}`);
              });
            }
          });
          for (const id of ids) clearHandlersForDownload(id);
        } catch {}
        continue;
      }

      if (torrent.numPeers === 0 && torrent.downloadSpeed === 0) {
        logger.debug("WEBTORRENT", `Stale torrent detected, reannouncing: ${torrent.name}`);
        reannounce(torrent);
      }
    }
  }, HEALTH_CHECK_INTERVAL_MS);

  healthCheckTimer.unref();
}

export function stopHealthCheck(): void {
  if (healthCheckTimer) {
    clearInterval(healthCheckTimer);
    healthCheckTimer = null;
  }
}

export function clearHandlersForDownload(downloadId: string): void {
  handlersAttached.delete(downloadId);
  lastSyncTimestamps.delete(downloadId);
  latestTvScopeByDownload.delete(downloadId);
}
