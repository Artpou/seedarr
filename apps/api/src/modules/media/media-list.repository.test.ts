import { beforeEach, describe, expect, it } from "vitest";

import { download } from "@/modules/download/download.schema";
import { media, userLikes, watchProgress } from "@/modules/media/media.schema";
import { listEnrichedMedia } from "@/modules/media/media-list.repository";
import { user } from "@/modules/user/user.schema";
import { createTestDb, testDbRef } from "@/tests/test.helper";

describe("media-list.repository", () => {
  beforeEach(() => {
    testDbRef.current = createTestDb();
    testDbRef.current
      .insert(user)
      .values({ id: "u1", username: "alice", password: "x", role: "member", createdAt: new Date() })
      .run();
    testDbRef.current
      .insert(media)
      .values([
        { id: 1, type: "movie", title: "Alpha", imdbId: "tt1", vote_average: 8 },
        { id: 2, type: "movie", title: "Beta", imdbId: "tt2", vote_average: 5 },
        { id: 3, type: "tv", title: "Gamma Show", imdbId: "tt3", vote_average: 7 },
      ])
      .run();
    testDbRef.current.insert(userLikes).values({ userId: "u1", mediaId: 1, createdAt: new Date() }).run();
  });

  it("filters by type", async () => {
    const movies = await listEnrichedMedia("u1", { type: "movie" });
    expect(movies.map((m) => m.id)).toEqual([1, 2]);
  });

  it("filters likes for user", async () => {
    const liked = await listEnrichedMedia("u1", { filter: "like" });
    expect(liked.map((m) => m.id)).toEqual([1]);
  });

  it("filters by minimum vote average", async () => {
    const results = await listEnrichedMedia("u1", { vote_average_gte: 7 });
    expect(results.map((m) => m.id)).toEqual([1, 3]);
  });

  it("ranks the library by active downloads, then watching, then addition date", async () => {
    testDbRef.current
      .insert(media)
      .values([
        { id: 4, type: "movie", title: "Watching", imdbId: "tt4" },
        { id: 5, type: "movie", title: "Newest", imdbId: "tt5" },
      ])
      .run();

    const torrent = (partial: { done?: boolean; paused?: boolean }) =>
      ({
        infoHash: "h",
        magnetURI: "magnet:?xt=urn:btih:h",
        announce: [],
        timeRemaining: 0,
        received: 0,
        downloaded: 0,
        uploaded: 0,
        downloadSpeed: 0,
        uploadSpeed: 0,
        progress: partial.done ? 1 : 0.4,
        ratio: 0,
        length: 1,
        pieceLength: 1,
        lastPieceLength: 1,
        numPeers: 0,
        path: "/downloads",
        ready: true,
        paused: partial.paused ?? false,
        done: partial.done ?? false,
        name: "t",
        maxWebConns: 1,
        files: [],
      }) as never;

    testDbRef.current
      .insert(download)
      .values([
        {
          id: "dl-old",
          userId: "u1",
          mediaId: 1,
          torrent: torrent({ done: true }),
          createdAt: new Date("2024-01-01"),
        },
        {
          id: "dl-paused",
          userId: "u1",
          mediaId: 2,
          torrent: torrent({ paused: true }),
          createdAt: new Date("2024-02-01"),
        },
        {
          id: "dl-active",
          userId: "u1",
          mediaId: 3,
          torrent: torrent({}),
          createdAt: new Date("2024-03-01"),
        },
        {
          id: "dl-watching",
          userId: "u1",
          mediaId: 4,
          torrent: torrent({ done: true }),
          createdAt: new Date("2024-01-15"),
        },
        {
          id: "dl-new",
          userId: "u1",
          mediaId: 5,
          torrent: torrent({ done: true }),
          createdAt: new Date("2024-04-01"),
        },
      ])
      .run();

    testDbRef.current
      .insert(watchProgress)
      .values({
        userId: "u1",
        mediaId: 4,
        downloadId: "dl-watching",
        position: 40,
        duration: 100,
        completed: false,
        updatedAt: new Date("2024-05-01"),
      })
      .run();

    const results = await listEnrichedMedia("u1", { filter: "downloaded" });
    expect(results.map((m) => m.id)).toEqual([3, 2, 4, 5, 1]);
  });
});
