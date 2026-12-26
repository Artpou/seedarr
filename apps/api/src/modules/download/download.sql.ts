import { inArray, type SQL, sql } from "drizzle-orm";

import { download } from "@/modules/download/download.schema";
import { moduleRepository } from "@/modules/module/module.repository";

/** Hide downloads that only exist on a disabled storage. */
export async function visibleDownloadSql(): Promise<SQL | undefined> {
  const disabledIds = await moduleRepository.listDisabledStorageModuleIds();
  if (disabledIds.length === 0) return undefined;

  return sql`NOT (
      ${download.torrent} IS NULL AND ${download.libraryFiles} IS NULL AND ${download.moduleStorageId} IS NOT NULL
        AND ${inArray(download.moduleStorageId, disabledIds)}
    )`;
}
