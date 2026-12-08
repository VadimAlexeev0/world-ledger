import type { ConsoleStatus } from "@/reading/data/console";

import type { Tone } from "./ui";

// How the header's figures read as state (DESIGN.md §13.2): the budget turns amber past 80% of the
// cap and red at it; credit amber under $2 and red under $0.50; capture red when no run has ended
// in 15 minutes, amber when a source failed in the last two runs.

const BUDGET_WARNING = 0.8;
const CREDIT_WARNING = 2;
const CREDIT_CRITICAL = 0.5;
const CAPTURE_STALE_MS = 15 * 60_000;

export const budgetTone = (budget: ConsoleStatus["budget"]): Tone => {
  if (budget.cap === null || budget.cap <= 0) {
    return "neutral";
  }
  const share = budget.spent / budget.cap;
  if (share >= 1) {
    return "critical";
  }
  return share >= BUDGET_WARNING ? "warning" : "neutral";
};

export const creditTone = (credit: ConsoleStatus["credit"]): Tone => {
  if (!credit) {
    return "neutral";
  }
  if (credit.left < CREDIT_CRITICAL) {
    return "critical";
  }
  return credit.left < CREDIT_WARNING ? "warning" : "good";
};

/** Anthropic's balance as a state: unknown is neutral, low is amber, nearly gone red. */
export const anthropicTone = (balance: ConsoleStatus["anthropic"]): Tone =>
  balance && "left" in balance
    ? creditTone({ left: balance.left, total: balance.topUps })
    : "neutral";

export const captureTone = (
  status: Pick<ConsoleStatus, "now" | "capture">
): Tone => {
  const { lastRun, failing } = status.capture;
  if (lastRun === null || status.now - lastRun > CAPTURE_STALE_MS) {
    return "critical";
  }
  return failing > 0 ? "warning" : "good";
};
