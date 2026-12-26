export interface ByteRange {
  start: number;
  end: number;
}

function getContentType(fileName: string): string {
  const ext = fileName.toLowerCase();
  if (ext.endsWith(".webm")) return "video/webm";
  if (ext.endsWith(".avi")) return "video/x-msvideo";
  if (ext.endsWith(".mov")) return "video/quicktime";
  if (ext.endsWith(".mkv")) return "video/x-matroska";
  return "video/mp4";
}

export function parseRangeHeader(
  rangeHeader: string | undefined,
  size: number,
): ByteRange | "unsatisfiable" | undefined {
  if (!rangeHeader) return undefined;

  const [startStr, endStr] = rangeHeader.replace(/bytes=/, "").split("-");
  const start = Number.parseInt(startStr, 10);
  const end = endStr ? Number.parseInt(endStr, 10) : size - 1;

  const isValid = !Number.isNaN(start) && start >= 0 && start <= end && end < size;
  return isValid ? { start, end } : "unsatisfiable";
}

export function buildStreamHeaders(fileName: string, size: number, range?: ByteRange): Record<string, string> {
  if (!range) {
    return {
      "Content-Type": getContentType(fileName),
      "Content-Length": String(size),
      "Accept-Ranges": "bytes",
    };
  }
  return {
    "Content-Type": getContentType(fileName),
    "Content-Range": `bytes ${range.start}-${range.end}/${size}`,
    "Content-Length": String(range.end - range.start + 1),
    "Accept-Ranges": "bytes",
  };
}

export function isFsNotFoundError(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    (error.code === "ENOENT" || error.code === "ENOTDIR")
  );
}
