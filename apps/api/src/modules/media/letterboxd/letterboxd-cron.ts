import { formatError } from "@seedarr/shared";

import { logger } from "@/shared/helpers/logger.helper";

import { activityFor } from "@/modules/activity/activity.service";
import { syncLetterboxdDiary } from "@/modules/media/letterboxd/letterboxd-sync.service";
import { moduleRepository } from "@/modules/module/module.repository";
import { userRepository } from "@/modules/user/user.repository";

/** Local server time. */
const SYNC_HOUR = 4;

export function msUntilNextSync(now = new Date()): number {
  const next = new Date(now);
  next.setHours(SYNC_HOUR, 0, 0, 0);
  if (next <= now) next.setDate(next.getDate() + 1);
  return next.getTime() - now.getTime();
}

/** Same sync as the manual button, for every user who has a Letterboxd username. One failure does not stop the rest. */
export async function syncAllLetterboxdDiaries(): Promise<void> {
  const row = await moduleRepository.findFirstByTypes(["letterboxd"]);
  if (!row?.enabled) return;

  for (const userId of await userRepository.listLetterboxdUserIds()) {
    const log = { action: "REMOTE_SYNC" as const, moduleId: row.id, userId };
    try {
      const result = await syncLetterboxdDiary(userId);
      await activityFor(userId).log({ ...log, type: "SUCCESS", metadata: { source: "letterboxd", ...result } });
    } catch (error) {
      logger.error("LETTERBOXD", `Daily sync failed for user ${userId}:`, error);
      await activityFor(userId).log({
        ...log,
        type: "ERROR",
        metadata: { source: "letterboxd", error: formatError(error) },
      });
    }
  }
}

/** Runs once a day. A run missed while the server was off is not replayed. */
export function scheduleLetterboxdSync(): void {
  setTimeout(() => {
    syncAllLetterboxdDiaries()
      .catch((error) => logger.error("LETTERBOXD", "Daily sync failed:", error))
      .finally(scheduleLetterboxdSync);
  }, msUntilNextSync()).unref();
}
