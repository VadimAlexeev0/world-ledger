import { llmCall } from "@world-ledger/db/schema/ledger";
import { gte, sql } from "drizzle-orm";

import type { Services } from "../services";

const DAY_MS = 86_400_000;

// Optional stages pause at a share of the daily budget, so core processing keeps running longer (§6.8).
export const OPTIONAL_BUDGET_SHARE = 0.8;

export const isOverBudget = async (
  { db, env }: Services,
  share = 1
): Promise<boolean> => {
  const budget = Number(env.DAILY_BUDGET_USD) * share;
  if (!(budget > 0)) {
    return false;
  }
  const [row] = await db
    .select({ spent: sql<number>`coalesce(sum(${llmCall.costUsd}), 0)` })
    .from(llmCall)
    .where(gte(llmCall.createdAt, new Date(Date.now() - DAY_MS)));
  return (row?.spent ?? 0) >= budget;
};
