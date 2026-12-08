import type { Database } from "@world-ledger/db";
import { setting } from "@world-ledger/db/schema/app";
import { agentTurn } from "@world-ledger/db/schema/ledger";
import { and, gte, inArray, sql } from "drizzle-orm";

// The daily cap (architecture.md §4): what every model turn cost since midnight UTC, against
// DAILY_BUDGET_USD. At the cap, sessions already running finish and new documents wait for the
// next UTC day; capture never pauses.

export const DEFAULT_DAILY_BUDGET_USD = 20;

export interface Budget {
  cap: number;
  spent: number;
  // The UTC day it is counted for, as YYYY-MM-DD.
  day: string;
  reached: boolean;
  // A cap spread over the day: reaching it is pacing, not news for the owner.
  paced?: boolean;
}

/** The cap from its setting: a positive number of dollars, else the default. */
export const dailyCap = (value?: string): number => {
  const cap = Number(value);
  return Number.isFinite(cap) && cap > 0 ? cap : DEFAULT_DAILY_BUDGET_USD;
};

export const utcDay = (now: Date): string => now.toISOString().slice(0, 10);

const dayStart = (now: Date): Date => new Date(`${utcDay(now)}T00:00:00Z`);

/** What the model turns of this UTC day have cost so far: only these models' turns, when given. */
export const budgetToday = async (
  db: Database,
  cap: number,
  now: Date = new Date(),
  models?: readonly string[]
): Promise<Budget> => {
  const [row] = await db
    .select({ spent: sql<number>`coalesce(sum(${agentTurn.costUsd}), 0)` })
    .from(agentTurn)
    .where(
      and(
        gte(agentTurn.createdAt, dayStart(now)),
        models ? inArray(agentTurn.model, [...models]) : undefined
      )
    );
  const spent = row?.spent ?? 0;
  return { cap, spent, day: utcDay(now), reached: spent >= cap };
};

const MINUTES_PER_HOUR = 60;
const DAY_MINUTES = 24 * MINUTES_PER_HOUR;
// A paced cap runs an hour ahead of an even spread, so readers started late in an hour can finish.
const PACE_LEAD_MINUTES = 60;

/**
 * A daily cap spread evenly over the UTC day: by each moment, the share of the cap the day has
 * reached, an hour ahead. A plan metered by the month never runs dry before the day ends.
 */
export const pacedCap = (cap: number, now: Date): number => {
  const minutes = now.getUTCHours() * MINUTES_PER_HOUR + now.getUTCMinutes();
  return cap * Math.min(1, (minutes + PACE_LEAD_MINUTES) / DAY_MINUTES);
};

const ALERT_KEY = "budget_alert_day";

/**
 * Notes that the owner is being told the cap was reached today. True only for the first call on a
 * given day, so the alert goes out once however often the cron sees the cap.
 */
export const firstAlertOfDay = async (
  db: Database,
  day: string
): Promise<boolean> => {
  const updated = await db
    .insert(setting)
    .values({ key: ALERT_KEY, value: day })
    .onConflictDoUpdate({
      target: setting.key,
      set: { value: day, updatedAt: new Date() },
      setWhere: sql`${setting.value} != ${day}`,
    })
    .returning({ key: setting.key });
  return updated.length > 0;
};

/** Forgets today's alert, when sending it failed, so the next look tries again. */
export const releaseAlert = async (db: Database): Promise<void> => {
  await db.delete(setting).where(sql`${setting.key} = ${ALERT_KEY}`);
};
