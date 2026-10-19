import { hasOpenRouter } from "./services";

const KEY_URL = "https://openrouter.ai/api/v1/key";

interface KeyResponse {
  data?: {
    label?: string;
    limit?: number | null;
    limit_remaining?: number | null;
    limit_reset?: string | null;
    usage?: number;
    usage_daily?: number;
    is_free_tier?: boolean;
    free_model_daily_requests?: {
      used: number;
      limit: number;
      remaining: number;
    } | null;
  };
  error?: { code?: number; message?: string };
}

/**
 * What OpenRouter reports about the configured key: its credit limit, spend and free-model
 * allowance. The key itself never leaves the Worker. Asked of openrouter.ai directly: the
 * gateway proxies model calls, not account endpoints.
 */
export const openRouterKey = async (env: Env) => {
  if (!hasOpenRouter(env)) {
    return { configured: false as const };
  }
  const response = await fetch(KEY_URL, {
    headers: { authorization: `Bearer ${env.OPENROUTER_API_KEY}` },
  });
  const body = (await response.json().catch(() => ({}))) as KeyResponse;
  if (!response.ok || !body.data) {
    return {
      configured: true as const,
      ok: false as const,
      status: response.status,
      error: body.error?.message ?? null,
    };
  }
  const { data } = body;
  return {
    configured: true as const,
    ok: true as const,
    label: data.label ?? null,
    freeTier: data.is_free_tier ?? null,
    creditLimit: data.limit ?? null,
    creditRemaining: data.limit_remaining ?? null,
    limitReset: data.limit_reset ?? null,
    usage: data.usage ?? null,
    usageToday: data.usage_daily ?? null,
    freeModelRequests: data.free_model_daily_requests ?? null,
  };
};
