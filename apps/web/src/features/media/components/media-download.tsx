import { Trans, useLingui } from "@lingui/react/macro";
import { ArrowsClockwiseIcon, HardDrivesIcon, MegaphoneIcon, WarningCircleIcon } from "@phosphor-icons/react";
import type { Download } from "@seedarr/sdk";

import { Badge } from "@/shared/ui/badge";
import { Button } from "@/shared/ui/button";
import { Card } from "@/shared/ui/card";

import { DownloadFilesList } from "@/features/downloads/components/download-files-list";
import { DownloadMetadata } from "@/features/downloads/components/download-metadata";
import { DownloadProgress } from "@/features/downloads/components/download-progress";
import { DownloadNetworkCard } from "@/features/downloads/components/network/download-network-card";
import { DownloadNetworkChart } from "@/features/downloads/components/network/download-network-chart";
import { getDownloadFolder, getDownloadStatus, getTorrentFiles } from "@/features/downloads/helpers/downloads.helper";
import {
  useDownloadReannounce,
  useDownloadRecheck,
  useDownloadTransfer,
} from "@/features/downloads/hooks/download.queries";
import { useStorageModule } from "@/features/module/hooks/use-module";
import { tvArrowUpHandler } from "@/features/tv-mode/tv-arrow.helper";
import { tvMediaDownloadActionFocusKey } from "@/features/tv-mode/tv-focus-keys";
import { useTvMode } from "@/features/tv-mode/tv-mode-store";

interface MediaDownloadProps {
  downloads: Download[];
  mediaType?: "movie" | "tv";
  tvDetailTabFocusKey?: string;
}

export function MediaDownload({ downloads, mediaType, tvDetailTabFocusKey }: MediaDownloadProps) {
  if (downloads.length === 0) {
    return null;
  }

  return (
    <div className="space-y-6">
      {downloads.map((dl) => (
        <DownloadEntry key={dl.id} download={dl} mediaType={mediaType} tvDetailTabFocusKey={tvDetailTabFocusKey} />
      ))}
    </div>
  );
}

function DownloadEntry({
  download,
  mediaType,
  tvDetailTabFocusKey,
}: {
  download: Download;
  mediaType?: "movie" | "tv";
  tvDetailTabFocusKey?: string;
}) {
  const { t } = useLingui();
  const tvMode = useTvMode();
  const type = mediaType ?? "movie";
  const mediaId = download.mediaId ?? download.id;
  const dlFocus = (action: Parameters<typeof tvMediaDownloadActionFocusKey>[3]) =>
    tvMediaDownloadActionFocusKey(type, mediaId, download.id, action);
  const tvUp = tvArrowUpHandler(tvDetailTabFocusKey);
  const tvBtn = (
    action: Parameters<typeof tvMediaDownloadActionFocusKey>[3],
    onPress: () => void,
    accessibilityLabel: string,
    enabled = true,
  ) => (tvMode ? { focusKey: dlFocus(action), onPress, accessibilityLabel, enabled, ...tvUp } : undefined);

  const recheckTorrent = useDownloadRecheck();
  const reannounce = useDownloadReannounce();
  const transfer = useDownloadTransfer();
  const { isEnabled: storageRemoteEnabled } = useStorageModule();

  const status = getDownloadStatus(download);
  const torrentFiles = getTorrentFiles(download);
  const folder = getDownloadFolder(download);
  const { downloadSpeed, uploadSpeed, numPeers } = download.torrent ?? {};
  const isPaused = status === "paused";
  const isCompleted = status === "completed";
  const isActive =
    Boolean(download.torrent && !download.torrent.done && !isPaused) || Boolean(download.torrent?.transferring);
  const hasActiveTorrentSession = isActive || isPaused;
  const showProgress = isActive || isPaused;
  const canTransfer =
    Boolean(download.torrent?.done && !download.remoteFiles?.length && !download.torrent?.transferring) &&
    storageRemoteEnabled;

  return (
    <div className="space-y-4">
      <div className="flex items-start justify-between gap-3 flex-wrap">
        <div className="min-w-0 flex-1">
          <h3 className="hidden sm:block font-semibold truncate">{download.torrent?.name || download.id}</h3>
          {folder && <p className="text-xs text-muted-foreground font-mono truncate mt-0.5">{folder}</p>}
          <div className="flex items-center gap-2 mt-1 flex-wrap">
            <DownloadMetadata download={download} />
            {status === "failed" && (
              <Badge variant="destructive" className="text-xs">
                <Trans>Failed</Trans>
              </Badge>
            )}
          </div>
        </div>

        <div className="flex items-center gap-1 flex-wrap">
          {hasActiveTorrentSession && !isCompleted && (
            <Button
              size="icon"
              variant="secondary"
              icon={ArrowsClockwiseIcon}
              disabled={recheckTorrent.isPending}
              onClick={() => recheckTorrent.mutate(download.id)}
              tooltip={tvMode ? undefined : <Trans>Recheck torrent</Trans>}
              tv={tvBtn(
                "recheck",
                () => recheckTorrent.mutate(download.id),
                t`Recheck torrent`,
                !recheckTorrent.isPending,
              )}
            />
          )}
          {hasActiveTorrentSession && !isPaused && (
            <Button
              size="icon"
              variant="secondary"
              icon={MegaphoneIcon}
              disabled={reannounce.isPending}
              onClick={() => reannounce.mutate(download.id)}
              tooltip={tvMode ? undefined : <Trans>Reannounce torrent</Trans>}
              tv={tvBtn(
                "reannounce",
                () => reannounce.mutate(download.id),
                t`Reannounce torrent`,
                !reannounce.isPending,
              )}
            />
          )}
          {canTransfer && (
            <Button
              size="icon"
              variant="secondary"
              icon={HardDrivesIcon}
              disabled={transfer.isPending}
              onClick={() => transfer.mutate(download.id)}
              tooltip={tvMode ? undefined : <Trans>Transfer torrent</Trans>}
              tv={tvBtn("transfer", () => transfer.mutate(download.id), t`Transfer torrent`, !transfer.isPending)}
            />
          )}
        </div>
      </div>

      {download.error && (
        <div className="flex items-start gap-2 p-3 bg-destructive/10 border border-destructive/20 rounded-lg">
          <WarningCircleIcon className="size-4 text-destructive shrink-0 mt-0.5" />
          <p className="text-sm text-destructive">{download.error}</p>
        </div>
      )}

      {showProgress && (
        <Card className="p-4 gap-0">
          <DownloadProgress
            download={download}
            size="lg"
            tvPauseResumeFocusKey={tvMode ? dlFocus("pause-resume") : undefined}
            tvArrowUpFocusKey={tvDetailTabFocusKey}
          />
        </Card>
      )}

      {isCompleted ? (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center gap-3">
            <div className="w-full sm:w-auto sm:min-w-[140px]">
              <DownloadNetworkCard type="upload" value={uploadSpeed} />
            </div>
            <div className="w-full sm:w-auto sm:min-w-[140px]">
              <DownloadNetworkCard type="peers" value={numPeers} />
            </div>
          </div>
          {torrentFiles.length > 0 && (
            <Card className="p-4 gap-0 w-full">
              <DownloadFilesList files={torrentFiles} tvExpandFocusKey={tvMode ? dlFocus("files-toggle") : undefined} />
            </Card>
          )}
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <div className="space-y-3">
            <DownloadNetworkChart download={download} />
            <div className="flex w-full flex-col gap-2">
              <DownloadNetworkCard type="download" value={downloadSpeed} />
              <DownloadNetworkCard type="upload" value={uploadSpeed} />
              <DownloadNetworkCard type="peers" value={numPeers} />
            </div>
          </div>
          {torrentFiles.length > 0 && (
            <Card className="p-4 gap-0">
              <DownloadFilesList files={torrentFiles} tvExpandFocusKey={tvMode ? dlFocus("files-toggle") : undefined} />
            </Card>
          )}
        </div>
      )}

      <div className="border-b border-border/50" />
    </div>
  );
}
