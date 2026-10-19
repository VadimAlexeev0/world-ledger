import type { Database } from "@world-ledger/db";
import { setting } from "@world-ledger/db/schema/app";
import { eq } from "drizzle-orm";

// The owner's switch for unattended spend, flipped in the admin console (§6.9). Off by default:
// a new stage processes nothing on its own until the owner turns it on.
const LIVE_PROCESSING = "live_processing";

export const isLiveProcessing = async (db: Database): Promise<boolean> => {
  const [row] = await db
    .select({ value: setting.value })
    .from(setting)
    .where(eq(setting.key, LIVE_PROCESSING))
    .limit(1);
  return row?.value === "on";
};

export const setLiveProcessing = async (db: Database, on: boolean) => {
  const value = on ? "on" : "off";
  await db
    .insert(setting)
    .values({ key: LIVE_PROCESSING, value })
    .onConflictDoUpdate({ target: setting.key, set: { value } });
};
