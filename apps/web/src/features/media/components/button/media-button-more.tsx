import { Fragment, useState } from "react";

import { Trans, useLingui } from "@lingui/react/macro";
import { ArrowCounterClockwiseIcon, ArrowsLeftRightIcon, DotsThreeIcon, TrashIcon } from "@phosphor-icons/react";
import type { Download } from "@seedarr/sdk";

import { Button } from "@/shared/ui/button";
import {
  DropDrawer,
  DropDrawerContent,
  DropDrawerGroup,
  DropDrawerItem,
  DropDrawerLabel,
  DropDrawerTrigger,
} from "@/shared/ui/dropdrawer";

import {
  type DownloadAction,
  MediaDownloadActionDialogs,
} from "@/features/media/components/modal/media-download-action-dialogs";
import { useResetProgress } from "@/features/media/hooks/media.queries";
import {
  tvMediaDownloadActionFocusKey,
  tvMediaMoreFocusKey,
  tvMediaResetProgressFocusKey,
} from "@/features/tv-mode/tv-focus-keys";
import { useTvMode } from "@/features/tv-mode/tv-mode-store";

interface MediaButtonMoreProps {
  downloads: Download[];
  mediaType: "movie" | "tv";
  mediaId: number;
  /** The current user started or finished this media. */
  hasProgress: boolean;
  className?: string;
}

type Selection = { download: Download; action: DownloadAction };

/** Reset progress, and change media / delete for the torrent downloads of a media. TV mode expands inline (spatial navigation). */
export function MediaButtonMore({ downloads, mediaType, mediaId, hasProgress, className }: MediaButtonMoreProps) {
  const { t } = useLingui();
  const tvMode = useTvMode();
  const resetProgress = useResetProgress();
  const [expanded, setExpanded] = useState(false);
  const [selection, setSelection] = useState<Selection | null>(null);

  if (downloads.length === 0 && !hasProgress) return null;

  const hasMany = downloads.length > 1;
  const focusKey = (download: Download, action: "change-media" | "delete" | "delete-cancel" | "delete-confirm") =>
    tvMediaDownloadActionFocusKey(mediaType, mediaId, download.id, action);
  const toggle = () => setExpanded((value) => !value);

  const trigger = (
    <Button
      variant="secondary"
      size="lg"
      className={className}
      icon={DotsThreeIcon}
      tv={
        tvMode
          ? { focusKey: tvMediaMoreFocusKey(mediaType, mediaId), onPress: toggle, accessibilityLabel: t`More...` }
          : undefined
      }
    >
      <Trans>More...</Trans>
    </Button>
  );

  return (
    <>
      {tvMode ? (
        <>
          {trigger}
          {expanded && hasProgress && (
            <Button
              variant="secondary"
              size="lg"
              className={className}
              icon={ArrowCounterClockwiseIcon}
              tv={{
                focusKey: tvMediaResetProgressFocusKey(mediaType, mediaId),
                onPress: () => resetProgress.mutate(mediaId),
                accessibilityLabel: t`Reset progress`,
              }}
            >
              <Trans>Reset progress</Trans>
            </Button>
          )}
          {expanded &&
            downloads.map((download) => (
              <Fragment key={download.id}>
                {hasMany && <p className="truncate text-xs text-muted-foreground">{download.torrent?.name}</p>}
                <Button
                  variant="secondary"
                  size="lg"
                  className={className}
                  icon={ArrowsLeftRightIcon}
                  tv={{
                    focusKey: focusKey(download, "change-media"),
                    onPress: () => setSelection({ download, action: "change-media" }),
                    accessibilityLabel: t`Change media`,
                  }}
                >
                  <Trans>Change media</Trans>
                </Button>
                <Button
                  variant="destructive"
                  size="lg"
                  className={className}
                  icon={TrashIcon}
                  tv={{
                    focusKey: focusKey(download, "delete"),
                    onPress: () => setSelection({ download, action: "delete" }),
                    accessibilityLabel: t`Delete`,
                  }}
                >
                  <Trans>Delete</Trans>
                </Button>
              </Fragment>
            ))}
        </>
      ) : (
        <DropDrawer>
          <DropDrawerTrigger asChild>{trigger}</DropDrawerTrigger>
          <DropDrawerContent className="md:w-(--radix-dropdown-menu-trigger-width)">
            {hasProgress && (
              <DropDrawerGroup>
                <DropDrawerItem
                  icon={<ArrowCounterClockwiseIcon className="size-4" />}
                  onSelect={() => resetProgress.mutate(mediaId)}
                >
                  <Trans>Reset progress</Trans>
                </DropDrawerItem>
              </DropDrawerGroup>
            )}
            {downloads.map((download) => (
              <DropDrawerGroup key={download.id}>
                {hasMany && <DropDrawerLabel className="max-w-64 truncate">{download.torrent?.name}</DropDrawerLabel>}
                <DropDrawerItem
                  icon={<ArrowsLeftRightIcon className="size-4" />}
                  onSelect={() => setSelection({ download, action: "change-media" })}
                >
                  <Trans>Change media</Trans>
                </DropDrawerItem>
                <DropDrawerItem
                  variant="destructive"
                  icon={<TrashIcon className="size-4" />}
                  onSelect={() => setSelection({ download, action: "delete" })}
                >
                  <Trans>Delete</Trans>
                </DropDrawerItem>
              </DropDrawerGroup>
            ))}
          </DropDrawerContent>
        </DropDrawer>
      )}

      {selection && (
        <MediaDownloadActionDialogs
          download={selection.download}
          action={selection.action}
          onClose={() => setSelection(null)}
          mediaType={mediaType}
          deleteScope="torrent"
          deleteDescription={
            <Trans>
              This will stop the torrent and delete local files. If a remote copy exists, it will not be affected.
            </Trans>
          }
          tvCancelFocusKey={tvMode ? focusKey(selection.download, "delete-cancel") : undefined}
          tvConfirmFocusKey={tvMode ? focusKey(selection.download, "delete-confirm") : undefined}
        />
      )}
    </>
  );
}
