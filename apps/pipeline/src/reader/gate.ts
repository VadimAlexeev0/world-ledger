import { resolveJob } from "@world-ledger/agents/jobs";
import type { Database } from "@world-ledger/db";
import {
  isLiveProcessing,
  liveSince,
  readNowUntil,
} from "@world-ledger/db/settings";
import {
  budgetToday,
  dailyCap,
  firstAlertOfDay,
  releaseAlert,
} from "@world-ledger/store/budget";
import type { Budget } from "@world-ledger/store/budget";

import { stageBudget } from "../budget";
import { hasModelKey, loadChoices, providerAccess } from "./context";
import { commandCodeHold } from "./meters";

// Whether new reader sessions may start (architecture.md §4). They need a model key, the owner's
// live-processing switch on, the day's budget unspent, and room on the plan that reads them. A
// closed gate leaves documents fetched: they wait, and the sweep starts them once it opens.

const PLAN_SPENT = "the model plan's limit is reached";

/** Whether the plan readers run on holds them back: Command Code meters its own windows. */
const planHeld = async (env: Env, db: Database): Promise<boolean> => {
  const read = resolveJob("reader.read", await loadChoices(db));
  const key = providerAccess(env).commandcode?.apiKey;
  if (read.provider !== "commandcode" || key === undefined) {
    return false;
  }
  const hold = await commandCodeHold(key);
  return hold.held;
};

export type ReadingGate =
  | { open: true; since: Date | null }
  | {
      open: false;
      reason:
        | "no model key"
        | "live processing is off"
        | "daily budget spent"
        | typeof PLAN_SPENT;
      budget: Budget | null;
    };

export const readingGate = async (
  env: Env,
  db: Database,
  now: Date = new Date()
): Promise<ReadingGate> => {
  if (!(await hasModelKey(env, db))) {
    return { open: false, reason: "no model key", budget: null };
  }
  if (!(await isLiveProcessing(db))) {
    return { open: false, reason: "live processing is off", budget: null };
  }
  const budget = await stageBudget(env, db, now);
  if (budget.reached) {
    return { open: false, reason: "daily budget spent", budget };
  }
  if (await planHeld(env, db)) {
    return { open: false, reason: PLAN_SPENT, budget: null };
  }
  return { open: true, since: await liveSince(db) };
};

export type OwnerReadGate =
  | { open: true }
  | {
      open: false;
      reason: "no model key" | "daily budget spent" | typeof PLAN_SPENT;
    };

/**
 * Whether the owner's own requests (Read now, Edit again, Redo) may start: a model key and the
 * day's budget unspent. The switch is not asked: the owner chose them, one by one. Nor is the
 * pace: readers it lets start take each share as it comes, and on 9 Dec it refused six story
 * edits for five hours (operations.md, "What spends").
 */
export const ownerReadGate = async (
  env: Env,
  db: Database,
  now: Date = new Date()
): Promise<OwnerReadGate> => {
  if (!(await hasModelKey(env, db))) {
    return { open: false, reason: "no model key" };
  }
  const day = await budgetToday(db, dailyCap(env.DAILY_BUDGET_USD), now);
  if (day.reached) {
    return { open: false, reason: "daily budget spent" };
  }
  // The plan's own limit binds the owner too: a request started past it only fails.
  return (await planHeld(env, db))
    ? { open: false, reason: PLAN_SPENT }
    : { open: true };
};

/**
 * Whether editors may follow what was filed: with the switch on, or for a while after the owner's
 * "Read now", which would otherwise leave its stories unwritten (architecture.md §4).
 */
export const editorsFollow = async (
  db: Database,
  now: Date = new Date()
): Promise<boolean> =>
  (await isLiveProcessing(db)) || (await readNowUntil(db, now)) !== null;

const dollars = (n: number) => `$${n.toFixed(2)}`;

/** Tells the owner, once a UTC day, that the cap was reached and new documents are waiting. */
export const alertBudgetSpent = async (
  env: Env,
  db: Database,
  budget: Budget
): Promise<void> => {
  if (!(await firstAlertOfDay(db, budget.day))) {
    return;
  }
  try {
    await env.EMAIL.send({
      from: { name: "World Ledger", email: env.DIGEST_SENDER },
      to: env.OWNER_EMAIL,
      subject: `Daily budget spent: ${dollars(budget.spent)} of ${dollars(budget.cap)}`,
      text: [
        `Model turns have cost ${dollars(budget.spent)} today (${budget.day}, UTC), against the daily cap of ${dollars(budget.cap)}.`,
        "Sessions already running will finish. New documents are still captured and wait; readers start on them after midnight UTC.",
        "The cap is DAILY_BUDGET_USD in the pipeline's settings.",
      ].join("\n\n"),
    });
  } catch {
    // Untold, so the next look tries again.
    await releaseAlert(db);
  }
};
