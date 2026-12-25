import type { SubdlSubtitle } from "@seedarr/sdk";
import { sanitizeFileName, subtitleMatchScore } from "@seedarr/shared";

import { detectLanguage } from "@/shared/helpers/lang.helper";

function normalizeLanguageCode(input: string): string | null {
  const trimmed = input.trim();
  if (!trimmed) return null;

  const upper = trimmed.toUpperCase();
  if (/^[A-Z]{2,3}$/.test(upper)) {
    if (upper === "US" || upper === "GB") return "EN";
    return upper.length === 2 ? upper : upper.slice(0, 2);
  }

  const detected = detectLanguage(trimmed);
  const iso2 = detected?.["2"]?.toUpperCase();
  if (!iso2) return null;
  if (iso2 === "EN") return "EN";
  return iso2;
}

function extractLanguageFromFileName(fileName: string, mediaTitle: string): string | null {
  const baseName =
    fileName
      .split("/")
      .pop()
      ?.replace(/\.(srt|vtt)$/i, "") ?? "";
  if (!baseName) return null;

  const safeTitle = sanitizeFileName(mediaTitle);
  const titlePrefix = `${safeTitle}.`;
  if (baseName.toLowerCase().startsWith(titlePrefix.toLowerCase())) {
    return normalizeLanguageCode(baseName.slice(titlePrefix.length));
  }

  const dottedLang = baseName.match(/\.([a-z]{2,3})$/i)?.[1];
  if (dottedLang) return normalizeLanguageCode(dottedLang);

  const wholeName = baseName.match(/^([a-z]{2,3})$/i)?.[1];
  if (wholeName) return normalizeLanguageCode(wholeName);

  return normalizeLanguageCode(baseName);
}

export function collectAddedSubtitleLanguages(
  mediaTitle: string,
  externalPaths: string[],
  torrentFileNames: string[],
): Set<string> {
  const languages = new Set<string>();

  for (const filePath of externalPaths) {
    const language = extractLanguageFromFileName(filePath, mediaTitle);
    if (language) languages.add(language);
  }

  for (const fileName of torrentFileNames) {
    if (!/\.(srt|vtt)$/i.test(fileName)) continue;
    const language = extractLanguageFromFileName(fileName, mediaTitle);
    if (language) languages.add(language);
  }

  return languages;
}

/** Best match first, with its sync likelihood against the video file name. */
export function rankSubtitles(subtitles: SubdlSubtitle[], videoName: string): { sub: SubdlSubtitle; score: number }[] {
  return subtitles
    .map((sub) => ({ sub, score: subtitleMatchScore(sub.release_name, videoName) }))
    .sort((left, right) => right.score - left.score);
}
