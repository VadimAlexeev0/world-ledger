import { eq } from "drizzle-orm";

import type { Database } from "./index";
import { setting } from "./schema/app";

// The owner's switch for unattended spend, flipped in the admin console (§6.9). Off by default:
// a new stage processes nothing on its own until the owner turns it on.
const LIVE_PROCESSING = "live_processing";
// Theses run unless the owner pauses them, to spend a scarce quota on the event feed.
const THESES = "theses";

const settingValue = async (db: Database, key: string) => {
  const [row] = await db
    .select({ value: setting.value })
    .from(setting)
    .where(eq(setting.key, key))
    .limit(1);
  return row?.value ?? null;
};

export const isLiveProcessing = async (db: Database): Promise<boolean> =>
  (await settingValue(db, LIVE_PROCESSING)) === "on";

export const thesesPaused = async (db: Database): Promise<boolean> =>
  (await settingValue(db, THESES)) === "off";

// The time it last changed is kept: turned on, only what is captured from then on starts by itself.
export const setLiveProcessing = async (db: Database, on: boolean) => {
  const value = on ? "on" : "off";
  if ((await isLiveProcessing(db)) === on) {
    return;
  }
  const updatedAt = new Date();
  await db
    .insert(setting)
    .values({ key: LIVE_PROCESSING, value, updatedAt })
    .onConflictDoUpdate({ target: setting.key, set: { value, updatedAt } });
};

/** When live processing was turned on, or null while it is off. */
export const liveSince = async (db: Database): Promise<Date | null> => {
  const [row] = await db
    .select({ value: setting.value, updatedAt: setting.updatedAt })
    .from(setting)
    .where(eq(setting.key, LIVE_PROCESSING))
    .limit(1);
  return row?.value === "on" ? row.updatedAt : null;
};
