import { z } from "zod";

import { mediaTypeEnum } from "./enums";
import { paginationDto } from "./pagination.dto";

export const mediaInputSchema = z.object({
  id: z.number().int(),
  imdbId: z.string(),
  type: z.enum(mediaTypeEnum),
  title: z.string(),
  original_title: z.string().nullable().optional(),
  sanitize_title: z.string().nullable().optional(),
  original_language: z.string().nullable().optional(),
  overview: z.string().nullable().optional(),
  poster_path: z.string().nullable().optional(),
  vote_average: z.number().nullable().optional(),
  release_date: z.string().nullable().optional(),
  duration: z.number().int().nullable().optional(),
  seasons_number: z.number().int().nullable().optional(),
  backdrop_path: z.string().nullable().optional(),
  categories: z.string().nullable().optional(),
});
export type MediaInput = z.infer<typeof mediaInputSchema>;

export const upsertReviewDto = z.object({
  score: z.number().min(0).max(10),
  comment: z.string().trim().max(4000).nullable().optional(),
  /** ISO date (YYYY-MM-DD) — updates review createdAt. */
  watchedAt: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .optional(),
  media: mediaInputSchema.optional(),
});
export type UpsertReviewInput = z.infer<typeof upsertReviewDto>;

export const listMediaDto = paginationDto.extend({
  type: z.enum(mediaTypeEnum).optional(),
  filter: z
    .enum(["like", "watch-list", "downloaded", "history", "reviewed", "rated", "calendar", "in-progress"])
    .optional(),
  userId: z.string().optional(),
  /** Pipe-separated genre names matched against media.categories (local library). */
  with_genres: z.string().optional(),
  /** Title search (local library lists). */
  q: z.string().optional(),
  vote_average_gte: z.number().optional(),
  release_date_gte: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .optional(),
  release_date_lte: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .optional(),
  with_runtime_gte: z.number().int().optional(),
  with_runtime_lte: z.number().int().optional(),
  sortBy: z.enum(["title", "date", "score", "progress"]).optional(),
  sortOrder: z.enum(["asc", "desc"]).optional(),
});
export type ListMediaQuery = z.infer<typeof listMediaDto>;

export const letterboxdSyncResponseDto = z.object({
  synced: z.number(),
  skipped: z.number(),
  errors: z.number(),
});
export type LetterboxdSyncResponse = z.infer<typeof letterboxdSyncResponseDto>;

export const updateProgressDto = z.object({
  position: z.number().int().min(0),
  duration: z.number().int().min(0),
  downloadId: z.string().optional(),
  subtitleDelay: z.number().min(-3600).max(3600).optional(),
  subtitleTrackSrc: z.string().max(2048).nullable().optional(),
});
export type UpdateProgressQuery = z.infer<typeof updateProgressDto>;
