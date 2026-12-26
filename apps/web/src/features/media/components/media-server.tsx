import { useState } from "react";

import { Trans } from "@lingui/react/macro";
import { ArrowsLeftRightIcon, CaretDownIcon, TrashIcon } from "@phosphor-icons/react";
import type { Download } from "@seedarr/sdk";

import { Button } from "@/shared/ui/button";
import {
  DropDrawer,
  DropDrawerContent,
  DropDrawerGroup,
  DropDrawerItem,
  DropDrawerTrigger,
} from "@/shared/ui/dropdrawer";

import { DownloadFilesList } from "@/features/downloads/components/download-files-list";
import { DownloadMetadata } from "@/features/downloads/components/download-metadata";
import { DownloadModalDelete } from "@/features/downloads/components/download-modal-delete";
import { getStoredFiles, toFileList } from "@/features/downloads/helpers/downloads.helper";
import { useDownloadDelete } from "@/features/downloads/hooks/download.queries";
import { MediaSearchModal } from "@/features/media/components/modal/media-search-modal";

interface MediaServerProps {
  downloads: Download[];
  mediaType?: "movie" | "tv";
}

export function MediaServer({ downloads, mediaType }: MediaServerProps) {
  if (downloads.length === 0) {
    return (
      <p className="py-8 text-center text-muted-foreground">
        <Trans>No remote files</Trans>
      </p>
    );
  }

  return (
    <div className="space-y-6">
      {downloads.map((dl) => (
        <ServerEntry key={dl.id} download={dl} mediaType={mediaType} />
      ))}
    </div>
  );
}

function ServerEntry({ download, mediaType }: { download: Download; mediaType?: "movie" | "tv" }) {
  const deleteDownload = useDownloadDelete();
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
  const [showChangeMedia, setShowChangeMedia] = useState(false);

  const files = toFileList(getStoredFiles(download));
  const firstPath = files[0]?.path ?? "";
  const folder = firstPath.split("/").slice(0, -1).join("/");

  return (
    <div className="space-y-4">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0 flex-1">
          <h3 className="font-semibold truncate">{folder.split("/").pop() || download.id}</h3>
          {folder && <p className="text-xs text-muted-foreground font-mono truncate mt-0.5">{folder}</p>}
          <div className="flex items-center gap-2 mt-1 flex-wrap">
            <DownloadMetadata download={download} />
          </div>
        </div>

        <DropDrawer>
          <DropDrawerTrigger asChild>
            <Button variant="secondary" icon={CaretDownIcon}>
              <Trans>Actions</Trans>
            </Button>
          </DropDrawerTrigger>
          <DropDrawerContent className="min-w-48 w-auto">
            <DropDrawerGroup>
              <DropDrawerItem
                icon={<ArrowsLeftRightIcon className="size-4" />}
                onSelect={() => setShowChangeMedia(true)}
              >
                <Trans>Change media</Trans>
              </DropDrawerItem>
              <DropDrawerItem
                variant="destructive"
                icon={<TrashIcon className="size-4" />}
                disabled={deleteDownload.isPending}
                onSelect={() => setShowDeleteConfirm(true)}
              >
                <Trans>Delete</Trans>
              </DropDrawerItem>
            </DropDrawerGroup>
          </DropDrawerContent>
        </DropDrawer>
      </div>

      {files.length > 0 && <DownloadFilesList files={files} />}

      <div className="border-b border-border/50" />

      <DownloadModalDelete
        open={showDeleteConfirm}
        setOpen={setShowDeleteConfirm}
        showLibraryOnly
        pending={deleteDownload.isPending}
        title={<Trans>Delete Remote Files</Trans>}
        description={
          <Trans>
            This will delete the remote files. Check the option below to only unlink them from Seedarr and keep the
            files on the server.
          </Trans>
        }
        onConfirm={(libraryOnly) => {
          deleteDownload.mutate(
            { id: download.id, scope: "remote", unlink: libraryOnly },
            { onSuccess: () => setShowDeleteConfirm(false) },
          );
        }}
      />

      <MediaSearchModal
        open={showChangeMedia}
        onOpenChange={setShowChangeMedia}
        downloadId={download.id}
        mediaId={download.mediaId ?? undefined}
        mediaType={mediaType}
      />
    </div>
  );
}
