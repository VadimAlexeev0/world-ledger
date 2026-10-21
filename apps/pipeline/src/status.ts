import { dailyCap } from "@world-ledger/store/budget";

// What the console's header needs that only the pipeline holds (DESIGN.md §13.2): the daily cap,
// and what is left at the model provider, which the owner otherwise learns only when it runs out.
// Not a model call, so it goes to the provider directly rather than through the gateway.

const CREDIT_URL = "https://openrouter.ai/api/v1/credits";
const CREDIT_TIMEOUT_MS = 3000;
// The header asks every half minute per open console; the balance moves slower than that.
const CREDIT_KEPT_MS = 60_000;

export interface Credit {
  total: number;
  used: number;
  left: number;
}

export interface PipelineStatus {
  cap: number;
  credit: Credit | null;
}

interface CreditsBody {
  data?: { total_credits?: number; total_usage?: number };
}

let kept: { at: number; credit: Credit | null } | null = null;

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
  return { cap: dailyCap(env.DAILY_BUDGET_USD), credit: kept.credit };
};
