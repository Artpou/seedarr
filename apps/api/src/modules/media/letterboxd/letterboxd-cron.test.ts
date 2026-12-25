import { sql } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { activityLog } from "@/modules/activity/activity.schema";
import { module } from "@/modules/module/module.schema";
import { user } from "@/modules/user/user.schema";
import { createTestDb, seedTestUser, testDbRef } from "@/tests/test.helper";

const { msUntilNextSync, syncAllLetterboxdDiaries } = await import("./letterboxd-cron");

const HOUR = 3_600_000;

describe("msUntilNextSync", () => {
  it("waits until 4am the same day when it is earlier", () => {
    expect(msUntilNextSync(new Date(2026, 5, 10, 1, 0))).toBe(3 * HOUR);
  });

  it("waits until the next day from 4am on", () => {
    expect(msUntilNextSync(new Date(2026, 5, 10, 4, 0))).toBe(24 * HOUR);
    expect(msUntilNextSync(new Date(2026, 5, 10, 22, 0))).toBe(6 * HOUR);
  });
});

describe("syncAllLetterboxdDiaries", () => {
  beforeEach(() => {
    testDbRef.current = createTestDb();
    vi.stubEnv("TMDB_API_KEY", "test-key");
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) =>
        url.includes("/broken/") ? new Response("", { status: 404 }) : new Response("<rss><channel></channel></rss>"),
      ),
    );
    for (const username of ["broken", "fine"]) {
      seedTestUser(testDbRef.current, { id: username, username, role: "member", createdAt: new Date() });
    }
    testDbRef.current.update(user).set({ letterboxdUsername: sql`username` }).run();
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  const enableModule = (enabled: boolean) =>
    testDbRef.current.insert(module).values({ type: "letterboxd", category: "social", enabled, config: {} }).run();

  it("syncs every linked user, even after one failed, and logs each result", async () => {
    enableModule(true);

    await syncAllLetterboxdDiaries();

    const logs = testDbRef.current.select().from(activityLog).all();
    expect(Object.fromEntries(logs.map((log) => [log.userId, log.type]))).toEqual({ broken: "ERROR", fine: "SUCCESS" });
  });

  it("does nothing when the module is disabled", async () => {
    enableModule(false);

    await syncAllLetterboxdDiaries();

    expect(fetch).not.toHaveBeenCalled();
  });
});
