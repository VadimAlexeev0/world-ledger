import { profileOf } from "@world-ledger/agents/harness/tiers";
import type { Database } from "@world-ledger/db";
import { budgetToday, dailyCap, pacedCap } from "@world-ledger/store/budget";
import type { Budget } from "@world-ledger/store/budget";

// The stage's budget (ARCHITECTURE.md §4): every model turn of the UTC day against
// DAILY_BUDGET_USD. A stage whose graph runs on Command Code also keeps that provider's turns
// under COMMANDCODE_DAILY_USD, spread over the day: its plan meters a month of credit, so a day
// that spent it all by noon would leave the rest of the day unread (owner, 24 Oct).

/** The Command Code models the stage's profile runs on. */
const commandCodeModels = (env: Env): string[] => [
  ...new Set(
    Object.values(profileOf(env.MODEL_PROFILE) ?? {})
      .filter((tier) => tier.provider === "commandcode")
      .map((tier) => tier.model)
  ),
];

/** Whether the stage paces its spend over the day: it reads newest first, a few at a time. */
export const isPaced = (env: Env): boolean =>
  Number(env.COMMANDCODE_DAILY_USD) > 0 && commandCodeModels(env).length > 0;

/** The budget that binds now: the paced one once it is reached, else the day's. */
export const stageBudget = async (
  env: Env,
  db: Database,
  now: Date = new Date()
): Promise<Budget> => {
  const day = await budgetToday(db, dailyCap(env.DAILY_BUDGET_USD), now);
  if (day.reached || !isPaced(env)) {
    return day;
  }
  const paced = await budgetToday(
    db,
    pacedCap(Number(env.COMMANDCODE_DAILY_USD), now),
    now,
    commandCodeModels(env)
  );
  return paced.reached ? { ...paced, paced: true } : day;
};
