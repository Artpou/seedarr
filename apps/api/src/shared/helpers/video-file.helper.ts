import { pickLargestBySize, VIDEO_EXTENSIONS } from "@seedarr/shared";

/** Pick largest video entry from an in-memory list (torrent files, remote listing…). */
export function pickLargestVideoFromEntries<T extends { name: string; length: number }>(files: T[]): T | undefined {
  const videos = files.filter((f) => VIDEO_EXTENSIONS.test(f.name));
  return pickLargestBySize(videos, (f) => f.length);
}
