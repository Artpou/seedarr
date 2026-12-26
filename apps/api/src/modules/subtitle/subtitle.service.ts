import type { SubtitlesSearchQuery } from "@seedarr/contracts";
import { VIDEO_EXTENSIONS } from "@seedarr/shared";

import { ForbiddenError } from "@/shared/errors/error";
import { getDownloadsRoot, resolveDownloadStagingPath } from "@/shared/helpers/path.helper";
import { AuthenticatedService } from "@/shared/services/authenticated.service";

import { downloadRepository } from "@/modules/download/download.repository";
import type { Download } from "@/modules/download/download.schema";
import { resolveDownloadLocalVideo } from "@/modules/download/paths.helper";
import fs from "node:fs/promises";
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
    return this.download(download, url, language, mediaTitle, scope);
  }

  /** Save the subtitle next to the playable video when possible. */
  async download(
    download: Download,
    url: string,
    language: string,
    mediaTitle: string,
    scope?: { season?: number; episode?: number },
  ): Promise<{ relativePath: string }> {
    const localVideo = await resolveDownloadLocalVideo(download, scope);
    const baseName = localVideo ? path.basename(localVideo.fileName, path.extname(localVideo.fileName)) : mediaTitle;
    const destDir = await subtitleDestDir(download, localVideo?.filePath);

    return saveSubdlSubtitle({ url, language, destDir, baseName });
  }
}

async function subtitleDestDir(download: Download, videoPath: string | undefined): Promise<string> {
  if (videoPath) return path.dirname(videoPath);
  const staging = resolveDownloadStagingPath(download);
  if (!staging) return getDownloadsRoot();
  if (VIDEO_EXTENSIONS.test(path.basename(staging))) return path.dirname(staging);
  try {
    if ((await fs.stat(staging)).isFile()) return path.dirname(staging);
  } catch {
    // staging folder may not exist yet
  }
  return staging;
}
