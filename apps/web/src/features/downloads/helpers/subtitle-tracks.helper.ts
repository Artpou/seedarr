import { detectLanguage, getCountryFlagUrl, getFlagUrl } from "@/shared/helpers/lang.helper";

export interface SubtitleTrack {
  kind: "subtitles";
  label: string;
  srclang: string;
  src: string;
  default: boolean;
  format: "srt" | "vtt" | "ass" | "ssa";
  /** Flag image, when the file name tells the language. */
  flag?: string;
}

export type SubtitlePlaybackScope = {
  season?: number;
  episode?: number;
};

/** Regional variants named in release files (`Canadian.fre`, `Brazilian.por`). */
const VARIANT_FLAGS: [RegExp, string][] = [
  [/canadian/i, "ca"],
  [/brazilian/i, "br"],
  [/latin.?american/i, "mx"],
  [/simplified/i, "cn"],
  [/traditional/i, "tw"],
];

function extractLangInfo(fileName: string): { label: string; srclang: string; flag?: string } {
  // `.HI`, `.SDH` and `.forced` follow the language: `HI` alone would read as Hindi.
  const nameWithoutExt = fileName.replace(/\.(srt|vtt|ass|ssa)$/i, "").replace(/(?<=\..*)(\.(hi|sdh|forced))+$/i, "");
  const match2 = nameWithoutExt.match(/\.([a-z]{2})$/i);
  const match3 = nameWithoutExt.match(/\.([a-z]{3})$/i);
  const justCode2 = nameWithoutExt.match(/^([a-z]{2})$/i);
  const justCode3 = nameWithoutExt.match(/^([a-z]{3})$/i);
  const langInput = (match2?.[1] || match3?.[1] || justCode2?.[1] || justCode3?.[1] || nameWithoutExt).toLowerCase();
  const detected = detectLanguage(langInput);
  const variant = detected ? VARIANT_FLAGS.find(([pattern]) => pattern.test(nameWithoutExt))?.[1] : undefined;
  return {
    label: (detected?.name || nameWithoutExt).slice(0, 20),
    srclang: detected?.[1] ?? "en",
    flag: variant ? getCountryFlagUrl(variant) : detected ? getFlagUrl(detected[1]) : undefined,
  };
}

/**
 * Same-origin relative URLs — prefetched to blob: URLs before handing to movi-player.
 * The server list is the only source: it holds what is on disk, already scoped to the episode.
 */
export function buildSubtitleTracks(downloadId: string, paths: string[]): SubtitleTrack[] {
  return paths.map((filePath, i) => {
    const { label, srclang, flag } = extractLangInfo(filePath.split("/").pop() || filePath);
    return {
      kind: "subtitles",
      label,
      srclang: `${srclang}-${i}`,
      src: `/streaming/${downloadId}/subtitles/${encodeURIComponent(filePath)}`,
      default: i === 0,
      format: "vtt",
      flag,
    };
  });
}

/** Normalize SRT → WebVTT for movi-player's cue parser. */
function ensureWebVtt(text: string): string {
  const normalized = text.replace(/\r\n/g, "\n").replace(/\r/g, "\n").trim();
  const body = normalized.replace(
    /(\d{1,2}):(\d{2}):(\d{2}),(\d{3})/g,
    (_m, h: string, m: string, s: string, ms: string) => `${h.padStart(2, "0")}:${m}:${s}.${ms}`,
  );
  if (body.startsWith("WEBVTT")) return body.endsWith("\n") ? body : `${body}\n`;
  return `WEBVTT\n\n${body}\n`;
}

/** Prefetch with cookies → blob URLs (movi-player's fetch has no credentials). */
export async function resolveSubtitleTracksToBlobs(tracks: SubtitleTrack[]): Promise<{
  tracks: SubtitleTrack[];
  blobUrls: string[];
}> {
  const blobUrls: string[] = [];
  const resolved: SubtitleTrack[] = [];

  for (const track of tracks) {
    try {
      const res = await fetch(track.src, { credentials: "include" });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const text = ensureWebVtt(await res.text());
      const url = URL.createObjectURL(new Blob([text], { type: "text/vtt;charset=utf-8" }));
      blobUrls.push(url);
      resolved.push({ ...track, src: url, format: "vtt" });
    } catch (error) {
      console.error("[subtitles] prefetch failed", track.src, error);
    }
  }

  return { tracks: resolved, blobUrls };
}
