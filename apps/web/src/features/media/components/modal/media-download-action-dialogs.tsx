import type { ReactNode } from "react";

import type { Download } from "@seedarr/sdk";

import { DownloadModalDelete } from "@/features/downloads/components/download-modal-delete";
import { useDownloadDelete } from "@/features/downloads/hooks/download.queries";
import { MediaSearchModal } from "@/features/media/components/modal/media-search-modal";
import { useTvBackIntercept } from "@/features/tv-mode/tv-back-intercept";
import { useTvMode } from "@/features/tv-mode/tv-mode-store";

export type DownloadAction = "change-media" | "delete";

interface MediaDownloadActionDialogsProps {
  download: Pick<Download, "id" | "mediaId">;
  action: DownloadAction | null;
  onClose: () => void;
  mediaType: "movie" | "tv";
  /** Omit to delete the whole download (local and remote). */
  deleteScope?: "torrent";
  deleteDescription?: ReactNode;
  tvCancelFocusKey?: string;
  tvConfirmFocusKey?: string;
}

/** Delete confirmation and change-media search for one download. */
export function MediaDownloadActionDialogs({
  download,
  action,
  onClose,
  mediaType,
  deleteScope,
  deleteDescription,
  tvCancelFocusKey,
  tvConfirmFocusKey,
}: MediaDownloadActionDialogsProps) {
  const tvMode = useTvMode();
  const deleteDownload = useDownloadDelete();
  const showChangeMedia = action === "change-media";

  useTvBackIntercept(tvMode && showChangeMedia, onClose);

  return (
    <>
      <DownloadModalDelete
        open={action === "delete"}
        setOpen={(open) => !open && onClose()}
        showLibraryOnly
        pending={deleteDownload.isPending}
        tvCancelFocusKey={tvCancelFocusKey}
        tvConfirmFocusKey={tvConfirmFocusKey}
        description={deleteDescription}
        onConfirm={(libraryOnly) => {
          deleteDownload.mutate({ id: download.id, scope: deleteScope, dbOnly: libraryOnly }, { onSuccess: onClose });
        }}
      />
      {showChangeMedia && (
        <MediaSearchModal
          open
          onOpenChange={(open) => !open && onClose()}
          downloadId={download.id}
          mediaId={download.mediaId ?? undefined}
          mediaType={mediaType}
        />
      )}
    </>
  );
}
