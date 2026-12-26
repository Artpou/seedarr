import { z } from "zod";

/** Languages offered by the subtitle search and the auto-download preference (SUBDL codes). */
export const SUBTITLE_LANGUAGE_CODES = ["EN", "FR", "ES", "DE", "IT", "PT", "NL", "PL", "RU", "JA", "KO"] as const;
export type SubtitleLanguageCode = (typeof SUBTITLE_LANGUAGE_CODES)[number];

export const subtitlesSearchDto = z.object({
  tmdb_id: z.string().max(32),
  languages: z.string().max(128),
  type: z.enum(["movie", "tv"]).optional(),
});
export type SubtitlesSearchQuery = z.infer<typeof subtitlesSearchDto>;

const playbackEpisodeScopeDto = z.object({
  season: z.number().int().positive().optional(),
  episode: z.number().int().positive().optional(),
});

export const downloadSubtitleDto = z
  .object({
    downloadId: z.string().max(128),
    url: z.string().max(2048),
    language: z.string().max(64),
    mediaTitle: z.string().max(512),
  })
  .merge(playbackEpisodeScopeDto);
export type DownloadSubtitleInput = z.infer<typeof downloadSubtitleDto>;

/** Same scope read from a query string. */
export const streamingSubtitlesQueryDto = z.object({
  season: z.coerce.number().int().positive().optional(),
  episode: z.coerce.number().int().positive().optional(),
});
export type StreamingSubtitlesQuery = z.infer<typeof streamingSubtitlesQueryDto>;
