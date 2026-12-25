import type { SubtitlesSearchQuery } from "@seedarr/contracts";

import { ForbiddenError } from "@/shared/errors/error";
import { getDownloadsRoot, requireDownloadFolderName, resolveWithinDownloads } from "@/shared/helpers/path.helper";
import { AuthenticatedService } from "@/shared/services/authenticated.service";

import { downloadRepository } from "@/modules/download/download.repository";
import type { Download } from "@/modules/download/download.schema";
import { resolveDownloadLocalVideo } from "@/modules/download/paths.helper";
import * as path from "node:path";
import { saveSubdlSubtitle, searchSubdl } from "./subtitle.helper";
import type { SubdlSearchResponse } from "./subtitle.types";

export class SubtitleService extends AuthenticatedService {
  async search(query: SubtitlesSearchQuery): Promise<SubdlSearchResponse> {
    return searchSubdl(query);
  }

  /** Resolve download ownership, then save subtitle into that folder. */
  async downloadForDownload(
    downloadId: string,
    url: string,
    language: string,
    mediaTitle: string,
    scope?: { season?: number; episode?: number },
  ): Promise<{ relativePath: string }> {
    const download = await downloadRepository.get(downloadId);
    if (download.userId !== this.user.id && !["owner", "admin"].includes(this.user.role)) {
      throw new ForbiddenError();
    }
    const downloadFolderPath = resolveWithinDownloads(requireDownloadFolderName(download));
    return this.download(download, downloadFolderPath, url, language, mediaTitle, scope);
  }

  /** Save the subtitle next to the playable video when possible. */
  async download(
    download: Download,
    downloadFolderPath: string,
    url: string,
    language: string,
    mediaTitle: string,
    scope?: { season?: number; episode?: number },
  ): Promise<{ relativePath: string }> {
    const downloadsRoot = getDownloadsRoot();
    const localVideo = await resolveDownloadLocalVideo(download, scope);
    const baseName = localVideo ? path.basename(localVideo.fileName, path.extname(localVideo.fileName)) : mediaTitle;
    const destDir = localVideo?.filePath?.startsWith(downloadsRoot + path.sep)
      ? path.dirname(localVideo.filePath)
      : downloadFolderPath;

    return saveSubdlSubtitle({ url, language, destDir, baseName });
  }
}
