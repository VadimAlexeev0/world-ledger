import type { ConsoleStatus } from "@/reading/data/console";

import type { Tone } from "./ui";

// How the header's figures read as state (design.md §13.2): the budget turns amber past 80% of the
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

// A window within this of its cap holds readers back (operations.md, "The plan's own limits").
const WINDOW_MARGIN = 1;

/**
 * Command Code's plan as a state: red once a window is within a dollar of its cap or the credit is
 * gone, when readers wait; amber past 80% of a window or under $2 of credit.
 */
export const planTone = (plan: ConsoleStatus["commandCode"]): Tone => {
  if (!plan) {
    return "neutral";
  }
  const spent = plan.windows.some((w) => w.cap - w.used < WINDOW_MARGIN);
  if (spent || plan.credit < WINDOW_MARGIN) {
    return "critical";
  }
  const near = plan.windows.some((w) => w.used / w.cap >= BUDGET_WARNING);
  return near || plan.credit < CREDIT_WARNING ? "warning" : "good";
};
