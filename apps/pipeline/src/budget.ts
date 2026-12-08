import { MODELS } from "@world-ledger/agents/harness/catalogue";
import type { Database } from "@world-ledger/db";
import { budgetToday, dailyCap, pacedCap } from "@world-ledger/store/budget";
import type { Budget } from "@world-ledger/store/budget";

// The stage's budget (architecture.md §4): every model turn of the UTC day against
// DAILY_BUDGET_USD. A stage whose graph runs on Command Code also keeps that provider's turns
// under COMMANDCODE_DAILY_USD, spread over the day: its plan meters a month of credit, so a day
// that spent it all by noon would leave the rest of the day unread (owner, 24 Oct).

// Every model the stage may run on Command Code, whichever jobs the owner put there.
const COMMAND_CODE_MODELS = [
  ...new Set(
    MODELS.filter((m) => m.provider === "commandcode").map((m) => m.model)
  ),
];

/** Whether the stage paces its spend over the day: it reads newest first, a few at a time. */
export const isPaced = (env: Env): boolean =>
  Number(env.COMMANDCODE_DAILY_USD) > 0;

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
    COMMAND_CODE_MODELS
  );
  return paced.reached ? { ...paced, paced: true } : day;
};
