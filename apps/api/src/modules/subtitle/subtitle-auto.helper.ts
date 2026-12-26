import { isSubtitleInLanguage, isVideoFile, pickLargestBySize, subtitleMatchScore } from "@seedarr/shared";

import { logger } from "@/shared/helpers/logger.helper";
import { resolveTorrentStorePath, resolveWithinDownloads } from "@/shared/helpers/path.helper";

import { downloadRepository } from "@/modules/download/download.repository";
import { mediaRepository } from "@/modules/media/media.repository";
import { userRepository } from "@/modules/user/user.repository";
import * as fs from "node:fs/promises";
import * as path from "node:path";
import { saveSubdlSubtitle, searchSubdl } from "./subtitle.helper";

/**
 * Fetch the best matching subtitle for a movie download, in the language of the user who started it.
 * Skips when one is already in the torrent or on disk. Never throws: a download must not fail for this.
 */
export async function autoDownloadSubtitle(downloadId: string): Promise<void> {
  try {
    const download = await downloadRepository.find(downloadId);
    if (!download?.torrent || !download.mediaId) return;

    const language = (await userRepository.find(download.userId))?.autoSubtitleLanguage;
    if (!language) return;

    const media = await mediaRepository.find(download.mediaId);
    if (media?.type !== "movie") return;

    const files = download.torrent.files;
    const video = pickLargestBySize(
      files.filter((file) => isVideoFile(file.name)),
      (file) => file.length,
    );
    if (!video) return;

    const destDir = resolveWithinDownloads(resolveTorrentStorePath(download), path.dirname(video.path));
    const videoBase = path.basename(video.name, path.extname(video.name));
    const onDisk = await fs.readdir(destDir).catch(() => []);
    // A movie torrent's subtitles are the movie's, whatever their name (`Subs/fre.srt`). The folder
    // on disk may be shared with other downloads: there, the name has to match the video.
    const sidecars = onDisk.filter((name) => name.toLowerCase().startsWith(videoBase.toLowerCase()));
    if ([...files.map((file) => file.path), ...sidecars].some((filePath) => isSubtitleInLanguage(filePath, language))) {
      return;
    }

    const { subtitles } = await searchSubdl({ tmdb_id: String(media.id), languages: language, type: "movie" });
    const [best] = (subtitles ?? [])
      .map((subtitle) => ({ subtitle, score: subtitleMatchScore(subtitle.release_name, video.name) }))
      .sort((a, b) => b.score - a.score || Number(a.subtitle.hi) - Number(b.subtitle.hi));
    if (!best) {
      logger.info("SUBTITLE", `No ${language} subtitle found for ${media.title}`);
      return;
    }

    await saveSubdlSubtitle({
      url: best.subtitle.url,
      language,
      destDir,
      baseName: path.basename(video.name, path.extname(video.name)),
    });
    logger.info("SUBTITLE", `Auto-downloaded ${best.subtitle.release_name} (${best.score}% match)`);
  } catch (error) {
    logger.warn("SUBTITLE", `Auto-download failed for ${downloadId}: ${error}`);
  }
}
