import { zValidator } from "@hono/zod-validator";
import { streamingSubtitlesQueryDto as playbackQueryDto, stringIdParamDto } from "@seedarr/contracts";
import { stream } from "hono/streaming";

import { streamingRateLimiter } from "@/shared/middlewares/rate-limiter.middleware";

import { StreamingService } from "./streaming.service";

/** Any authenticated user (session cookie) can stream any playable download. */
export const streamingRoutes = StreamingService.createRouter()
  .use("*", streamingRateLimiter)
  .get("/:id/info", zValidator("param", stringIdParamDto), zValidator("query", playbackQueryDto), async (c) => {
    const download = await c.var.service.getDownload(c.req.valid("param").id);
    return c.json(await c.var.service.getPlaybackInfo(download, c.req.valid("query")));
  })
  .get("/:id/direct", zValidator("param", stringIdParamDto), zValidator("query", playbackQueryDto), async (c) => {
    const download = await c.var.service.getDownload(c.req.valid("param").id);
    const range = c.req.header("range");
    const { status, headers, pipe } = await c.var.service.prepareDirectStream(download, range, c.req.valid("query"));

    c.status(status);
    for (const [key, value] of Object.entries(headers)) c.header(key, value);
    if (!pipe) return c.body(null);
    return stream(c, pipe);
  })
  .get("/:id/live", zValidator("param", stringIdParamDto), zValidator("query", playbackQueryDto), async (c) => {
    const download = await c.var.service.getDownload(c.req.valid("param").id);
    const { headers, pipe } = await c.var.service.prepareLiveStream(download, c.req.valid("query"));

    for (const [key, value] of Object.entries(headers)) c.header(key, value);
    return stream(c, pipe);
  })
  .get("/:id/subtitles", zValidator("param", stringIdParamDto), zValidator("query", playbackQueryDto), async (c) => {
    const download = await c.var.service.getDownload(c.req.valid("param").id);
    const { season, episode } = c.req.valid("query");
    return c.json(await c.var.service.listExternalSubtitles(download, { season, episode }));
  })
  .get("/:id/subtitles/:path{.+}", async (c) => {
    const id = c.req.param("id");
    const filePath = c.req.param("path") ?? "";
    if (!id) {
      return c.json({ error: "Missing download id" }, 400);
    }
    const download = await c.var.service.getDownload(id);
    const { content, contentType } = await c.var.service.getSubtitleFile(download, filePath);

    c.header("Content-Type", contentType);
    c.header("Access-Control-Allow-Origin", process.env.WEB_URL || "");
    c.header("Access-Control-Allow-Methods", "GET");
    c.header("Cache-Control", "private, no-cache");

    return c.body(content);
  });
