/** Short locale date for a torrent publish tag. Empty or invalid dates stay hidden. */
export function formatTorrentPublishDate(publishDate?: string | null): string | null {
  if (!publishDate) return null;
  const date = new Date(publishDate);
  if (Number.isNaN(date.getTime())) return null;
  return date.toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" });
}
