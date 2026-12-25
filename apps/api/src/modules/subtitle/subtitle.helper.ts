import type { SubtitlesSearchQuery } from "@seedarr/contracts";
import { MAX_ZIP_BYTES, sanitizeFileName } from "@seedarr/shared";

import { BadRequestError, NotFoundError, ServiceUnavailableError } from "@/shared/errors/error";
import { logger } from "@/shared/helpers/logger.helper";
import { assertWithinDownloads, getDownloadsRoot } from "@/shared/helpers/path.helper";

import { moduleRepository } from "@/modules/module/module.repository";
import * as fs from "node:fs/promises";
import * as path from "node:path";
import type { SubdlSearchResponse } from "./subtitle.types";

const SUBDL_API_BASE = "https://api.subdl.com/api/v1";
const SUBDL_DL_BASE = "https://dl.subdl.com";
const ALLOWED_SUBTITLE_DOMAINS = new Set(["dl.subdl.com", "api.subdl.com"]);

async function readCappedArrayBuffer(res: Response, maxBytes: number): Promise<Buffer> {
  const contentLength = Number(res.headers.get("content-length"));
  if (Number.isFinite(contentLength) && contentLength > maxBytes) {
    throw new BadRequestError(`Subtitle archive is too large (max ${Math.round(maxBytes / (1024 * 1024))}MB)`);
  }
  const buffer = Buffer.from(await res.arrayBuffer());
  if (buffer.length > maxBytes) {
    throw new BadRequestError(`Subtitle archive is too large (max ${Math.round(maxBytes / (1024 * 1024))}MB)`);
  }
  return buffer;
}

async function getSubdlApiKey(): Promise<string> {
  const row = await moduleRepository.findByType("subdl");
  const config = row?.config as { apiKey?: string } | undefined;
  const moduleKey = config?.apiKey?.trim();
  const key = moduleKey || process.env.SUBDL_API_KEY;
  if (!key) {
    throw new ServiceUnavailableError("SUBDL (missing API key — configure in Settings → Modules)");
  }
  if (row && !row.enabled) {
    throw new ServiceUnavailableError("SUBDL module is disabled");
  }
  return key;
}

const SUBDL_TIMEOUT_MS = 15_000;

export async function searchSubdl(query: SubtitlesSearchQuery): Promise<SubdlSearchResponse> {
  const apiKey = await getSubdlApiKey();
  const params = new URLSearchParams({
    api_key: apiKey,
    tmdb_id: query.tmdb_id,
    languages: query.languages,
    subs_per_page: "30",
    ...(query.type && { type: query.type }),
  });
  const url = `${SUBDL_API_BASE}/subtitles?${params.toString()}`;
  logger.debug("SUBTITLE", `SUBDL search tmdb=${query.tmdb_id} langs=${query.languages}`);
  const res = await fetch(url, { signal: AbortSignal.timeout(SUBDL_TIMEOUT_MS) });
  if (!res.ok) {
    throw new ServiceUnavailableError(`SUBDL (${res.status})`);
  }
  return (await res.json()) as SubdlSearchResponse;
}

/**
 * Download a subtitle zip from SUBDL and save its .srt/.vtt as `<baseName>.<language>.<ext>` in `destDir`.
 * Returns the path relative to DOWNLOADS_PATH for streaming subtitle routes.
 */
export async function saveSubdlSubtitle({
  url,
  language,
  destDir,
  baseName,
}: {
  url: string;
  language: string;
  destDir: string;
  baseName: string;
}): Promise<{ relativePath: string }> {
  assertWithinDownloads(destDir);
  let fullZipUrl: string;
  if (url.startsWith("http")) {
    const parsed = new URL(url);
    if (!ALLOWED_SUBTITLE_DOMAINS.has(parsed.hostname)) {
      throw new BadRequestError("Subtitle URL must be from a trusted source (subdl.com)");
    }
    fullZipUrl = url;
  } else {
    fullZipUrl = `${SUBDL_DL_BASE}${url}`;
  }
  const res = await fetch(fullZipUrl, { signal: AbortSignal.timeout(SUBDL_TIMEOUT_MS) });
  if (!res.ok) {
    throw new ServiceUnavailableError(`SUBDL download (${res.status})`);
  }
  const buffer = await readCappedArrayBuffer(res, MAX_ZIP_BYTES);

  const unzipper = await import("unzipper");
  const dir = await unzipper.Open.buffer(buffer);
  const subtitleEntry = dir.files.find(
    (f: { path: string }) =>
      !f.path.startsWith("__MACOSX") &&
      (f.path.toLowerCase().endsWith(".srt") || f.path.toLowerCase().endsWith(".vtt")),
  );
  if (!subtitleEntry) {
    throw new NotFoundError("Subtitle file (.srt/.vtt) in archive");
  }

  const ext = subtitleEntry.path.toLowerCase().endsWith(".vtt") ? ".vtt" : ".srt";
  const safeLang = sanitizeFileName(language).slice(0, 10);
  const destPath = path.join(destDir, `${sanitizeFileName(baseName)}.${safeLang}${ext}`);
  assertWithinDownloads(destPath);

  await fs.mkdir(destDir, { recursive: true });
  await fs.writeFile(destPath, await subtitleEntry.buffer());

  const relativePath = path.relative(getDownloadsRoot(), destPath).replace(/\\/g, "/");
  logger.info("SUBTITLE", `Saved ${language} subtitle to ${relativePath}`);
  return { relativePath };
}
