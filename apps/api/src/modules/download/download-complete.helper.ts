import { logger } from "@/shared/helpers/logger.helper";
import { probeVideoDuration } from "@/shared/helpers/video.helper";

import { activityFor } from "@/modules/activity/activity.service";
import { downloadRepository } from "@/modules/download/download.repository";
import { resolveDownloadLocalVideo } from "@/modules/download/paths.helper";
import { validatePendingRequestsForMedia } from "@/modules/request/request.helper";
import { remoteStorageService } from "@/modules/storage-config/remote/remote-storage.service";
import { autoDownloadSubtitle } from "@/modules/subtitle/subtitle-auto.helper";
import { runLocalLibraryHardlink } from "./local/local-library-hardlink";
import { markTransferStarting, runRemoteTransfer } from "./remote/remote-transfer.helper";

/**
 * Post-download orchestration: activity, request validate, duration probe, auto-transfer.
 * Called from webtorrent-sync once the torrent is marked done.
 */
export async function handleDownloadComplete(
  downloadId: string,
  options: { torrentName: string; scheduleUnload: (id: string) => void },
): Promise<void> {
  let dl = await downloadRepository.find(downloadId);

  await activityFor(dl?.userId).log({
    action: "DOWNLOAD_COMPLETE",
    mediaId: dl?.mediaId,
    metadata: { downloadId, name: options.torrentName },
  });

  if (dl?.mediaId) {
    await validatePendingRequestsForMedia(dl.mediaId);
  }

  if (dl?.torrent && !dl.torrent.durationSeconds) {
    const localVideo = await resolveDownloadLocalVideo(dl);
    const durationSeconds = localVideo ? await probeVideoDuration({ filePath: localVideo.filePath }) : undefined;
    if (durationSeconds != null) {
      await downloadRepository.updateTorrent(downloadId, { done: true, durationSeconds });
      dl = await downloadRepository.find(downloadId);
    }
  }

  await autoDownloadSubtitle(downloadId);

  // Local library hardlink (env-only) — finish before auto-transfer so local files still exist for link/copy.
  if (options.torrentName) {
    await runLocalLibraryHardlink(downloadId, options.torrentName);
  }

  if (dl?.torrent?.skipAutoTransfer) {
    options.scheduleUnload(downloadId);
    return;
  }

  const autoTransfer = await remoteStorageService.isAutoTransferEnabled();
  if (autoTransfer && options.torrentName) {
    await markTransferStarting(downloadId);
    runRemoteTransfer(downloadId, { isAutoTransfer: true }).catch((err: unknown) => {
      logger.error("WEBTORRENT", `Remote transfer failed for "${options.torrentName}": ${err}`);
    });
  }

  options.scheduleUnload(downloadId);
}
