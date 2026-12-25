import type { SubtitleLanguageCode } from "@seedarr/contracts";

import { SUBTITLE_EXTENSIONS } from "./subtitles";
import { VIDEO_EXTENSIONS } from "./video";

const LANGUAGE_FILE_TAGS: Record<SubtitleLanguageCode, readonly string[]> = {
  EN: ["en", "eng", "english"],
  FR: ["fr", "fre", "fra", "french", "vf", "vff", "vostfr"],
  ES: ["es", "spa", "spanish"],
  DE: ["de", "ger", "deu", "german"],
  IT: ["it", "ita", "italian"],
  PT: ["pt", "por", "portuguese"],
  NL: ["nl", "dut", "nld", "dutch"],
  PL: ["pl", "pol", "polish"],
  RU: ["ru", "rus", "russian"],
  JA: ["ja", "jpn", "japanese"],
  KO: ["ko", "kor", "korean"],
};

/** True when a subtitle file is tagged with the language (`Movie.fr.srt`, `Subs/English.srt`). */
export function isSubtitleInLanguage(filePath: string, language: SubtitleLanguageCode): boolean {
  if (!SUBTITLE_EXTENSIONS.test(filePath)) return false;
  const fileName = filePath.split("/").pop()?.replace(SUBTITLE_EXTENSIONS, "") ?? "";
  // The language tag sits at the end; earlier words belong to the title ("It", "De Palma").
  const tokens = fileName
    .toLowerCase()
    .split(/[^a-z]+/)
    .filter(Boolean)
    .slice(-2);
  if (tokens.at(-1) === "sdh" || tokens.at(-1) === "hi" || tokens.at(-1) === "forced") tokens.pop();
  const tag = tokens.at(-1);
  return tag != null && LANGUAGE_FILE_TAGS[language].includes(tag);
}

/** What decides subtitle sync, in order: the video source, then the release group. */
const FEATURES: { weight: number; matchWhenAbsent?: boolean; values: [string, RegExp][] }[] = [
  {
    weight: 35,
    values: [
      ["bluray", /\b(blu ?ray|b[dr] ?rip|remux)\b/],
      ["web", /\b(web ?dl|web ?rip|web)\b/],
      ["hdtv", /\bhdtv\b/],
      ["dvd", /\bdvd ?(rip|scr)?\b/],
      ["cam", /\b(cam ?rip|hd ?cam|telesync|hd ?ts)\b/],
    ],
  },
  {
    weight: 10,
    values: [
      ["2160p", /\b(2160p|4k)\b/],
      ["1080p", /\b1080p\b/],
      ["720p", /\b720p\b/],
      ["480p", /\b480p\b/],
    ],
  },
  {
    weight: 5,
    values: [
      ["x265", /\b(x ?265|h ?265|hevc)\b/],
      ["x264", /\b(x ?264|h ?264|avc)\b/],
      ["av1", /\bav1\b/],
    ],
  },
  {
    weight: 5,
    // Two plain cuts match each other.
    matchWhenAbsent: true,
    values: [
      ["extended", /\bextended\b/],
      ["directors", /\bdirector ?s? cut\b/],
      ["unrated", /\bunrated\b/],
      ["imax", /\bimax\b/],
    ],
  },
];

const GROUP_WEIGHT = 25;
const TITLE_WEIGHT = 20;

function normalizeRelease(name: string): string {
  // Not `toLatin`: it drops the dots and dashes that separate release tags.
  return name
    .replace(VIDEO_EXTENSIONS, "")
    .replace(SUBTITLE_EXTENSIONS, "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

function releaseGroup(name: string): string | null {
  const base = name.replace(VIDEO_EXTENSIONS, "").replace(SUBTITLE_EXTENSIONS, "").trim();
  if (/\b(yts|yify)\b/i.test(base)) return "yts";
  const match = base.match(/-\s*\[?([a-z0-9]+)(?:\.[a-z]{2,3})?\]?(?:\s*\[[^\]]*\])?$/i);
  const group = match?.[1]?.toLowerCase();
  // "WEB-DL" ends like a group tag.
  return group && group !== "dl" ? group : null;
}

/** Title words and year: everything before the first technical tag. */
function titleTokens(normalized: string): string[] {
  const cut = normalized.search(/\b(2160p|1080p|720p|480p|4k|blu ?ray|b[dr] ?rip|web|hdtv|dvd|extended|unrated)\b/);
  return (cut > 0 ? normalized.slice(0, cut) : normalized).split(" ").filter(Boolean);
}

/**
 * How likely a subtitle release is in sync with a video file, 0–100.
 * Only what the video name states is compared, so an unnamed file cannot reach 100.
 */
export function subtitleMatchScore(releaseName: string, videoName: string): number {
  const release = normalizeRelease(releaseName);
  const video = normalizeRelease(videoName);
  if (!release || !video) return 0;
  if (release === video) return 100;

  let score = 0;
  for (const { weight, matchWhenAbsent, values } of FEATURES) {
    const inRelease = values.find(([, pattern]) => pattern.test(release))?.[0];
    const inVideo = values.find(([, pattern]) => pattern.test(video))?.[0];
    if (inRelease === inVideo && (inVideo || matchWhenAbsent)) score += weight;
  }

  const videoGroup = releaseGroup(videoName);
  if (videoGroup && videoGroup === releaseGroup(releaseName)) score += GROUP_WEIGHT;

  const wanted = titleTokens(video);
  const found = new Set(titleTokens(release));
  if (wanted.length > 0) {
    score += Math.round((TITLE_WEIGHT * wanted.filter((token) => found.has(token)).length) / wanted.length);
  }

  // 100 is kept for an identical release name.
  return Math.min(99, score);
}
