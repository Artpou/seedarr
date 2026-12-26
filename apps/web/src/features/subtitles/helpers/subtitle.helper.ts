import { SUBTITLE_LANGUAGE_CODES } from "@seedarr/contracts";
import type { SubdlSubtitle } from "@seedarr/sdk";
import { isSubtitleInLanguage, subtitleMatchScore } from "@seedarr/shared";

/** Languages of the subtitle files the download already has. */
export function collectAddedSubtitleLanguages(paths: string[]): Set<string> {
  return new Set(SUBTITLE_LANGUAGE_CODES.filter((code) => paths.some((path) => isSubtitleInLanguage(path, code))));
}

/** Best match first, with its sync likelihood against the video file name. */
export function rankSubtitles(subtitles: SubdlSubtitle[], videoName: string): { sub: SubdlSubtitle; score: number }[] {
  return subtitles
    .map((sub) => ({ sub, score: subtitleMatchScore(sub.release_name, videoName) }))
    .sort((left, right) => right.score - left.score);
}
