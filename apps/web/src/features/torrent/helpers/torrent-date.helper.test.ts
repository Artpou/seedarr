import { describe, expect, it } from "vitest";

import { formatTorrentPublishDate } from "./torrent-date.helper";

describe("formatTorrentPublishDate", () => {
  it("hides missing or invalid dates", () => {
    expect(formatTorrentPublishDate(undefined)).toBeNull();
    expect(formatTorrentPublishDate("")).toBeNull();
    expect(formatTorrentPublishDate("not-a-date")).toBeNull();
  });

  it("formats a publish date", () => {
    expect(formatTorrentPublishDate("2024-01-15T00:00:00.000Z")).toMatch(/2024/);
  });
});
