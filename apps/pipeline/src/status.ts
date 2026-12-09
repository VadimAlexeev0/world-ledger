import { planMeters } from "@world-ledger/agents/harness/commandcode-meters";
import type { PlanMeters } from "@world-ledger/agents/harness/commandcode-meters";
import { createDb } from "@world-ledger/db";
import { readTopUps } from "@world-ledger/db/settings";
import { dailyCap } from "@world-ledger/store/budget";

import { providerAccess } from "./reader/context";
import { commandCodeMeters } from "./reader/meters";

// What the console's header needs that only the pipeline holds (design.md §13.2): the daily cap,
// and what is left at each model provider, which the owner otherwise learns only when it runs out.
// Not model calls, so they go to the providers directly rather than through the gateway.

const CREDIT_URL = "https://openrouter.ai/api/v1/credits";
const CREDIT_TIMEOUT_MS = 3000;
// The header asks every half minute per open console; the balance moves slower than that.
const CREDIT_KEPT_MS = 60_000;

export interface Credit {
  total: number;
  used: number;
  left: number;
}

/**
 * Anthropic's balance: the top-ups the owner entered less the cost its Admin API reports since the
 * first, or what is missing to know it (playground.md §7).
 */
export type AnthropicBalance =
  | { left: number; topUps: number; spent: number; since: number }
  | { missing: "key" | "top-ups" | "answer" };

export interface PipelineStatus {
  cap: number;
  credit: Credit | null;
  anthropic: AnthropicBalance;
  // Command Code's plan, when it holds a key and its meters answer (design.md §13.2).
  commandCode: PlanMeters | null;
}

interface CreditsBody {
  data?: { total_credits?: number; total_usage?: number };
}

let kept: { at: number; credit: Credit | null } | null = null;
// Anthropic's reported cost since a day, kept a while; the top-ups are read every time, so one the
// owner enters shows at once.
let keptCost: { at: number; since: number; spent: number | null } | null = null;

const COST_URL = "https://api.anthropic.com/v1/organizations/cost_report";
// The cost report is a day behind at best; asking every five minutes is plenty.
const COST_KEPT_MS = 5 * 60_000;
const COST_TIMEOUT_MS = 5000;
// Days of cost per page, as the API allows, and pages at most: a year of top-ups.
const DAYS_PER_PAGE = 31;
const MAX_PAGES = 13;
const CENTS = 100;
const DAY_MS = 86_400_000;

interface CostPage {
  data?: { results?: { amount?: string }[] }[];
  has_more?: boolean;
  next_page?: string | null;
}

/** What Anthropic reports the organisation spent since `since`, in dollars; null when it did not say. */
const fetchAnthropicCost = async (
  key: string,
  since: number,
  now: number
): Promise<number | null> => {
  let total = 0;
  let page: string | null = null;
  for (let n = 0; n < MAX_PAGES; n += 1) {
    const url = new URL(COST_URL);
    url.searchParams.set("starting_at", new Date(since).toISOString());
    url.searchParams.set("ending_at", new Date(now).toISOString());
    url.searchParams.set("bucket_width", "1d");
    url.searchParams.set("limit", String(DAYS_PER_PAGE));
    if (page) {
      url.searchParams.set("page", page);
    }
    // oxlint-disable-next-line no-await-in-loop -- pages follow one another
    const response = await fetch(url, {
      headers: { "x-api-key": key, "anthropic-version": "2023-06-01" },
      signal: AbortSignal.timeout(COST_TIMEOUT_MS),
    }).catch(() => null);
    if (!response?.ok) {
      return null;
    }
    // oxlint-disable-next-line no-await-in-loop -- pages follow one another
    const body = (await response.json()) as CostPage;
    for (const bucket of body.data ?? []) {
      for (const result of bucket.results ?? []) {
        // Amounts are cents, as decimal strings.
        total += Number(result.amount ?? 0) / CENTS;
      }
    }
    if (!(body.has_more && body.next_page)) {
      return total;
    }
    page = body.next_page;
  }
  return total;
};

const anthropicBalance = async (
  env: Env,
  now: number
): Promise<AnthropicBalance> => {
  if (!env.ANTHROPIC_ADMIN_KEY) {
    return { missing: "key" };
  }
  const topUps = await readTopUps(createDb(env));
  if (topUps.length === 0) {
    return { missing: "top-ups" };
  }
  // From the start of the day of the first top-up, as the report counts by UTC day.
  const first = Math.min(...topUps.map((t) => t.at));
  const since = first - (first % DAY_MS);
  if (
    !keptCost ||
    keptCost.since !== since ||
    now - keptCost.at > COST_KEPT_MS
  ) {
    keptCost = {
      at: now,
      since,
      spent: await fetchAnthropicCost(env.ANTHROPIC_ADMIN_KEY, since, now),
    };
  }
  const { spent } = keptCost;
  if (spent === null) {
    return { missing: "answer" };
  }
  const bought = topUps.reduce((sum, t) => sum + t.amountUsd, 0);
  return { left: bought - spent, topUps: bought, spent, since };
};

const fetchCredit = async (key: string): Promise<Credit | null> => {
  try {
    const response = await fetch(CREDIT_URL, {
      headers: { authorization: `Bearer ${key}` },
      signal: AbortSignal.timeout(CREDIT_TIMEOUT_MS),
    });
    if (!response.ok) {
      return null;
    }
    const { data } = (await response.json()) as CreditsBody;
    const total = Number(data?.total_credits);
    const used = Number(data?.total_usage);
    return Number.isFinite(total) && Number.isFinite(used)
      ? { total, used, left: total - used }
      : null;
  } catch {
    // Unknown for now: the header shows the credit as unavailable, and asks again next time.
    return null;
  }
};

const planOf = async (env: Env, now: number): Promise<PlanMeters | null> => {
  const key = providerAccess(env).commandcode?.apiKey;
  const meters = key ? await commandCodeMeters(key, now) : null;
  return meters ? planMeters(meters) : null;
};

export const pipelineStatus = async (
  env: Env,
  now: number = Date.now()
): Promise<PipelineStatus> => {
  if (!kept || now - kept.at > CREDIT_KEPT_MS) {
    kept = {
      at: now,
      credit: env.OPENROUTER_API_KEY
        ? await fetchCredit(env.OPENROUTER_API_KEY)
        : null,
    };
  }
  return {
    cap: dailyCap(env.DAILY_BUDGET_USD),
    credit: kept.credit,
    anthropic: await anthropicBalance(env, now),
    commandCode: await planOf(env, now),
  };
};
