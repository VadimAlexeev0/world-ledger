import type { ModelProfile } from "@world-ledger/db/schema/app";
import { llmCall } from "@world-ledger/db/schema/ledger";
import { and, gte, like, sql } from "drizzle-orm";

import { openRouterKey } from "../openrouter";
import type { Services } from "../services";

const DAY_MS = 86_400_000;
const HOUR_MS = 3_600_000;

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

// OpenRouter's free models allow the account a number of requests a day (1000 once credits are
// bought) and 20 a minute. A version on one spreads the day's allowance evenly over the hours,
// and keeps some back for the documents already under way and the hourly sweeps.
const FREE_MODEL = "%:free";
const HOURS_PER_DAY = 24;
const FREE_HOURLY_SHARE = 0.8;
const FREE_RESERVE = 100;
// Requests one started document costs on average: triage for every one, then extraction,
// placement, gating, integration and assessment for the half that is admitted (canary, Oct 2026),
// and the rounds in which resolve and placement search the ledger.
const REQUESTS_PER_DOCUMENT = 10;
const QUOTA_TTL_MS = 60_000;

const usesFreeModel = ({ all, stages = {} }: ModelProfile) =>
  [all, ...Object.values(stages)].some(
    (choice) =>
      choice?.provider === "openrouter" && choice.model.endsWith(":free")
  );

interface FreeQuota {
  limit: number;
  remaining: number;
}

let quota: { at: number; value: FreeQuota | null } | null = null;

// The account's allowance as OpenRouter counts it, across every deployment that shares the key.
const freeQuota = async (env: Env): Promise<FreeQuota | null> => {
  if (quota && Date.now() - quota.at < QUOTA_TTL_MS) {
    return quota.value;
  }
  const key = await openRouterKey(env).catch(() => null);
  const value =
    key?.configured && key.ok ? (key.freeModelRequests ?? null) : null;
  quota = { at: Date.now(), value };
  return value;
};

/** Requests this version sent free models in the last hour, each HTTP attempt counted. */
const freeRequestsLastHour = async ({ db }: Services): Promise<number> => {
  const [row] = await db
    .select({
      requests: sql<number>`coalesce(sum(max(1, json_array_length(${llmCall.attempts}))), 0)`,
    })
    .from(llmCall)
    .where(
      and(
        like(llmCall.model, FREE_MODEL),
        gte(llmCall.createdAt, new Date(Date.now() - HOUR_MS))
      )
    );
  return row?.requests ?? 0;
};

/**
 * How many more documents may start processing now: none over the spend budget, as many as
 * arrive on a paid model, and on a free one what this hour's share of the day's requests allows.
 */
export const documentAllowance = async (
  services: Services
): Promise<number> => {
  if (await isOverBudget(services)) {
    return 0;
  }
  if (!usesFreeModel(await services.models())) {
    return Number.POSITIVE_INFINITY;
  }
  const [day, hour] = await Promise.all([
    freeQuota(services.env),
    freeRequestsLastHour(services),
  ]);
  if (!day) {
    return 0;
  }
  const room = Math.min(
    (day.limit / HOURS_PER_DAY) * FREE_HOURLY_SHARE - hour,
    day.remaining - FREE_RESERVE
  );
  return Math.max(0, Math.floor(room / REQUESTS_PER_DOCUMENT));
};
