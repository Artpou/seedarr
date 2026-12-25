import { useState } from "react";

import { Trans, useLingui } from "@lingui/react/macro";
import {
  ArrowCounterClockwiseIcon,
  ArrowsLeftRightIcon,
  DotsThreeVerticalIcon,
  DownloadIcon,
  TrashIcon,
} from "@phosphor-icons/react";
import type { Media } from "@seedarr/sdk";
import { useQuery } from "@tanstack/react-query";

import { Button } from "@/shared/ui/button";
import {
  DropDrawer,
  DropDrawerContent,
  DropDrawerGroup,
  DropDrawerItem,
  DropDrawerTrigger,
} from "@/shared/ui/dropdrawer";

import { useAuth } from "@/features/auth/auth-store";
import { useRole } from "@/features/auth/hooks/use-role";
import { downloadQueries, useDownloadFile } from "@/features/downloads/hooks/download.queries";
import {
  type DownloadAction,
  MediaDownloadActionDialogs,
} from "@/features/media/components/modal/media-download-action-dialogs";
import { useResetProgress } from "@/features/media/hooks/media.queries";

/** "⋮" menu on a library card: download file, reset progress, change media, delete. */
export function MediaCardMenu({ media, className }: { media: Media; className?: string }) {
  const { t } = useLingui();
  const { isAdmin } = useRole();
  const currentUser = useAuth((s) => s.user);
  const downloadFile = useDownloadFile();
  const resetProgress = useResetProgress();
  const [open, setOpen] = useState(false);
  const [action, setAction] = useState<DownloadAction | null>(null);
  const { download } = media;

  const isComplete = !download?.torrent || download.torrent.done;

  const { data: videoFile } = useQuery({
    ...downloadQueries.videoFile(download?.id ?? ""),
    enabled: open && Boolean(download?.id) && isComplete,
  });

  if (!download) return null;

  const canManage = isAdmin || download.userId === currentUser?.id;

  return (
    <div className={className}>
      <DropDrawer open={open} onOpenChange={setOpen}>
        <DropDrawerTrigger asChild className="p-0 sm:p-0">
          <Button size="icon-sm" variant="ghost" rounded className="bg-black/70 text-white" aria-label={t`More...`}>
            <DotsThreeVerticalIcon />
          </Button>
        </DropDrawerTrigger>
        <DropDrawerContent align="end" className="min-w-48 w-auto">
          <DropDrawerGroup>
            <DropDrawerItem
              icon={<DownloadIcon className="size-4" />}
              disabled={!isComplete || !videoFile}
              onSelect={() => downloadFile.mutate(download.id)}
            >
              <Trans>Download</Trans>
            </DropDrawerItem>
            {(media.progress?.position ?? 0) > 0 && (
              <DropDrawerItem
                icon={<ArrowCounterClockwiseIcon className="size-4" />}
                onSelect={() => resetProgress.mutate(media.id)}
              >
                <Trans>Reset progress</Trans>
              </DropDrawerItem>
            )}
            {canManage && (
              <>
                <DropDrawerItem
                  icon={<ArrowsLeftRightIcon className="size-4" />}
                  onSelect={() => setAction("change-media")}
                >
                  <Trans>Change media</Trans>
                </DropDrawerItem>
                <DropDrawerItem
                  variant="destructive"
                  icon={<TrashIcon className="size-4" />}
                  onSelect={() => setAction("delete")}
                >
                  <Trans>Delete</Trans>
                </DropDrawerItem>
              </>
            )}
          </DropDrawerGroup>
        </DropDrawerContent>
      </DropDrawer>

      {action && (
        <MediaDownloadActionDialogs
          download={download}
          action={action}
          onClose={() => setAction(null)}
          mediaType={media.type === "tv" ? "tv" : "movie"}
        />
      )}
    </div>
  );
}
