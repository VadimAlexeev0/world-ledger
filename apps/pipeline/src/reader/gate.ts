import type { Database } from "@world-ledger/db";
import { isLiveProcessing, liveSince } from "@world-ledger/db/settings";
import {
  budgetToday,
  dailyCap,
  firstAlertOfDay,
  releaseAlert,
} from "@world-ledger/store/budget";
import type { Budget } from "@world-ledger/store/budget";

// Whether new reader sessions may start (ARCHITECTURE.md §4). They need a model key, the owner's
// live-processing switch on, and the day's budget unspent. A closed gate leaves documents fetched:
// they wait, and the sweep starts them once it opens, at the latest on the next UTC day.

export type ReadingGate =
  | { open: true; since: Date | null }
  | {
      open: false;
      reason: "no model key" | "live processing is off" | "daily budget spent";
      budget: Budget | null;
    };

export const readingGate = async (
  env: Env,
  db: Database,
  now: Date = new Date()
): Promise<ReadingGate> => {
  if (!env.OPENROUTER_API_KEY) {
    return { open: false, reason: "no model key", budget: null };
  }
  if (!(await isLiveProcessing(db))) {
    return { open: false, reason: "live processing is off", budget: null };
  }
  const budget = await budgetToday(db, dailyCap(env.DAILY_BUDGET_USD), now);
  if (budget.reached) {
    return { open: false, reason: "daily budget spent", budget };
  }
  return { open: true, since: await liveSince(db) };
};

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
