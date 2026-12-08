import { eq } from "drizzle-orm";

import type { Database } from "./index";
import { setting } from "./schema/app";

// The owner's switch for unattended spend, flipped in the console. Off by default: a new stage
// processes nothing on its own until the owner turns it on.
const LIVE_PROCESSING = "live_processing";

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

// The owner's "Read now" (owner, 21 Oct 2026): while the switch is off, the owner starts readers on
// chosen documents, and for a while after the editors follow what they filed, as they would live.
const READ_NOW_UNTIL = "read_now_until";
// Longer than a story waits to go quiet and its editor takes, so what a reading touched is written up.
export const READ_NOW_HOLD_MS = 3 * 3_600_000;

/** Until when editors follow the owner's "Read now", or null when they no longer do. */
export const readNowUntil = async (
  db: Database,
  now: Date = new Date()
): Promise<number | null> => {
  const until = Number(await settingValue(db, READ_NOW_UNTIL));
  return Number.isFinite(until) && until > now.getTime() ? until : null;
};

/** Editors follow the owner's readings from now for the hold, or longer if they already were. */
export const holdReadNow = async (
  db: Database,
  now: Date = new Date()
): Promise<number> => {
  const until = Math.max(
    (await readNowUntil(db, now)) ?? 0,
    now.getTime() + READ_NOW_HOLD_MS
  );
  await db
    .insert(setting)
    .values({ key: READ_NOW_UNTIL, value: String(until), updatedAt: now })
    .onConflictDoUpdate({
      target: setting.key,
      set: { value: String(until), updatedAt: now },
    });
  return until;
};

// Work asked of production through its database, taken up by the next cron (apps/pipeline/src/
// owner-request.ts), and how it went.
const OWNER_REQUEST = "owner_request";
export const OWNER_REQUEST_DONE = "owner_request_done";

/** The waiting request, parsed, and gone from the table; null when none waits or it is not JSON. */
export const takeOwnerRequest = async (db: Database): Promise<unknown> => {
  const [row] = await db
    .delete(setting)
    .where(eq(setting.key, OWNER_REQUEST))
    .returning({ value: setting.value });
  if (!row) {
    return null;
  }
  try {
    return JSON.parse(row.value) as unknown;
  } catch {
    return { invalid: row.value };
  }
};

/** Any setting, as stored: null when it was never set. */
export const readSetting = (
  db: Database,
  key: string
): Promise<string | null> => settingValue(db, key);

export const writeSetting = async (
  db: Database,
  key: string,
  value: string
) => {
  const updatedAt = new Date();
  await db
    .insert(setting)
    .values({ key, value, updatedAt })
    .onConflictDoUpdate({ target: setting.key, set: { value, updatedAt } });
};

// The auditor's marks (architecture.md §6): the ledger clock its last "since" audit reached,
// its last sample's score, and every sample's claims added up by bloc, which the console shows.
export const AUDIT_SINCE = "audit_since_clock";
export const AUDIT_SAMPLE = "audit_last_sample";
export const AUDIT_SYMMETRY = "audit_symmetry";

// What the owner has bought at Anthropic, entered in the console: Anthropic has no API for the
// credit left, so the header shows these less the cost its Admin API reports since the first
// (playground.md §7).
const TOP_UPS = "anthropic_top_ups";
// The newest this many are kept; each is one line in the console.
const MAX_TOP_UPS = 100;

export interface TopUp {
  amountUsd: number;
  // When it was bought, ms since the epoch.
  at: number;
}

const isTopUp = (value: unknown): value is TopUp =>
  typeof value === "object" &&
  value !== null &&
  "amountUsd" in value &&
  "at" in value &&
  typeof value.amountUsd === "number" &&
  typeof value.at === "number";

export const readTopUps = async (db: Database): Promise<TopUp[]> => {
  const raw = await settingValue(db, TOP_UPS);
  if (!raw) {
    return [];
  }
  try {
    const parsed: unknown = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter(isTopUp) : [];
  } catch {
    return [];
  }
};

export const addTopUp = async (db: Database, topUp: TopUp): Promise<void> => {
  const kept = [...(await readTopUps(db)), topUp]
    .toSorted((a, b) => a.at - b.at)
    .slice(-MAX_TOP_UPS);
  await writeSetting(db, TOP_UPS, JSON.stringify(kept));
};

// The owner's model for each job (packages/agents/src/jobs.ts), as JSON by job key, chosen in the
// console (owner, 8 Dec 2026). The console records every change as a case with its reason.
const MODEL_CHOICES = "model_choices";

/** The saved choices, parsed but not checked: the pipeline drops any that no longer fit. */
export const modelChoices = async (db: Database): Promise<unknown> => {
  const value = await settingValue(db, MODEL_CHOICES);
  if (!value) {
    return {};
  }
  try {
    return JSON.parse(value) as unknown;
  } catch {
    return {};
  }
};

export const saveModelChoices = async (
  db: Database,
  choices: Record<string, unknown>,
  now: Date = new Date()
) => {
  const value = JSON.stringify(choices);
  await db
    .insert(setting)
    .values({ key: MODEL_CHOICES, value, updatedAt: now })
    .onConflictDoUpdate({
      target: setting.key,
      set: { value, updatedAt: now },
    });
};
