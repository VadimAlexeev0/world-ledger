import { llmCall } from "@world-ledger/db/schema/ledger";
import { gte, sql } from "drizzle-orm";

import type { Services } from "../services";

const DAY_MS = 86_400_000;

// Optional stages pause at a share of the daily budget, so core processing keeps running longer (§6.8).
export const OPTIONAL_BUDGET_SHARE = 0.8;

/** Model spend over the last 24 hours, the window the budget is measured on. */
export const spentToday = async ({ db }: Services): Promise<number> => {
  const [row] = await db
    .select({ spent: sql<number>`coalesce(sum(${llmCall.costUsd}), 0)` })
    .from(llmCall)
    .where(gte(llmCall.createdAt, new Date(Date.now() - DAY_MS)));
  return row?.spent ?? 0;
};

/** The daily budget in dollars, or null when none is set. */
export const dailyBudget = ({ env }: Services): number | null => {
  const budget = Number(env.DAILY_BUDGET_USD);
  return budget > 0 ? budget : null;
};

export const isOverBudget = async (
  services: Services,
  share = 1
): Promise<boolean> => {
  const budget = dailyBudget(services);
  if (budget === null) {
    return false;
  }
  return (await spentToday(services)) >= budget * share;
};
