import type {
  ModelChoice,
  ModelPrice,
  ModelProvider,
} from "@world-ledger/db/schema/app";
import { llmCall } from "@world-ledger/db/schema/ledger";
import { newId } from "@world-ledger/ledger/ids";
import type { Llm } from "@world-ledger/llm/client";
import { modelChoiceSchema } from "@world-ledger/llm/profile";
import { desc, eq } from "drizzle-orm";
import { z } from "zod";

import { createServices, hasOpenRouter } from "./services";

const OPENROUTER_MODELS = "https://openrouter.ai/api/v1/models";
const ANTHROPIC_MODELS = "https://api.anthropic.com/v1/models?limit=1000";
const ANTHROPIC_VERSION = "2023-06-01";
// The lists change a few times a week; an isolate asks again after an hour.
const CATALOG_TTL_MS = 3_600_000;
const PER_MILLION = 1_000_000;
const ANTHROPIC_PREFIX = "anthropic/";
// "claude-haiku-5-5" on Anthropic is "anthropic/claude-haiku-5.5" on OpenRouter.
const MINOR_VERSION = /-(?<major>\d+)-(?<minor>\d+)$/u;

/** One model either provider offers, in one shape for the console's picker. */
export interface CatalogModel {
  provider: ModelProvider;
  id: string;
  name: string;
  created: string | null;
  contextLength: number | null;
  maxOutput: number | null;
  price: ModelPrice | null;
  free: boolean;
  // The provider enforces a JSON schema; without it, JSON mode with the schema in the prompt.
  structuredOutputs: boolean;
  jsonMode: boolean;
  tools: boolean;
  // Reasoning efforts the model takes; empty when it takes none.
  efforts: string[];
  // Anthropic's lifecycle, or OpenRouter's announced expiry.
  retiring: string | null;
}

interface OpenRouterModel {
  id: string;
  name: string;
  created?: number;
  context_length?: number | null;
  pricing?: Record<string, unknown>;
  top_provider?: { max_completion_tokens?: number | null } | null;
  supported_parameters?: string[];
  reasoning?: { supported_efforts?: string[] } | null;
  expiration_date?: string | null;
}

interface AnthropicModel {
  id: string;
  display_name: string;
  created_at: string;
  lifecycle?: "active" | "deprecated" | "retired";
  retires_at?: string | null;
  max_input_tokens?: number | null;
  max_tokens?: number | null;
  capabilities?: {
    structured_outputs?: { supported: boolean };
    effort?: Record<string, { supported: boolean } | boolean | null> | null;
  } | null;
}

const perMillion = (value: unknown): number | null => {
  const n = typeof value === "string" ? Number(value) : Number.NaN;
  return Number.isFinite(n) ? n * PER_MILLION : null;
};

const priceOf = (pricing: Record<string, unknown> = {}): ModelPrice | null => {
  const input = perMillion(pricing.prompt);
  const output = perMillion(pricing.completion);
  if (input === null || output === null) {
    return null;
  }
  return {
    input,
    output,
    cacheRead: perMillion(pricing.input_cache_read) ?? input,
    cacheWrite: perMillion(pricing.input_cache_write) ?? input,
  };
};

const fromOpenRouter = (model: OpenRouterModel): CatalogModel => {
  const params = new Set(model.supported_parameters);
  const price = priceOf(model.pricing);
  return {
    provider: "openrouter",
    id: model.id,
    name: model.name,
    created: model.created
      ? new Date(model.created * 1000).toISOString()
      : null,
    contextLength: model.context_length ?? null,
    maxOutput: model.top_provider?.max_completion_tokens ?? null,
    price,
    free:
      model.id.endsWith(":free") || (price?.input === 0 && price.output === 0),
    structuredOutputs: params.has("structured_outputs"),
    jsonMode: params.has("response_format"),
    tools: params.has("tools"),
    efforts: (model.reasoning?.supported_efforts ?? []).filter(
      (effort) => effort !== "none"
    ),
    retiring: model.expiration_date ?? null,
  };
};

const anthropicEfforts = (model: AnthropicModel) =>
  Object.entries(model.capabilities?.effort ?? {}).flatMap(
    ([level, support]) =>
      level !== "supported" && typeof support === "object" && support?.supported
        ? [level]
        : []
  );

const fromAnthropic = (
  model: AnthropicModel,
  prices: Map<string, ModelPrice | null>
): CatalogModel => ({
  provider: "anthropic",
  id: model.id,
  name: model.display_name,
  created: model.created_at,
  contextLength: model.max_input_tokens ?? null,
  maxOutput: model.max_tokens ?? null,
  // Anthropic's list has no prices; OpenRouter resells the same models at the same rates.
  price:
    prices.get(
      `${ANTHROPIC_PREFIX}${model.id.replace(MINOR_VERSION, "-$<major>.$<minor>")}`
    ) ?? null,
  free: false,
  structuredOutputs: model.capabilities?.structured_outputs?.supported ?? false,
  jsonMode: false,
  tools: true,
  efforts: anthropicEfforts(model),
  retiring:
    model.lifecycle && model.lifecycle !== "active"
      ? (model.retires_at ?? model.lifecycle)
      : null,
});

const openRouterModels = async (env: Env): Promise<OpenRouterModel[]> => {
  const response = await fetch(OPENROUTER_MODELS, {
    headers: hasOpenRouter(env)
      ? { authorization: `Bearer ${env.OPENROUTER_API_KEY}` }
      : {},
  });
  if (!response.ok) {
    throw new Error(`OpenRouter models: ${response.status}`);
  }
  const body = (await response.json()) as { data?: OpenRouterModel[] };
  return body.data ?? [];
};

const anthropicModels = async (env: Env): Promise<AnthropicModel[]> => {
  if (env.ANTHROPIC_API_KEY.length === 0) {
    return [];
  }
  const response = await fetch(ANTHROPIC_MODELS, {
    headers: {
      "x-api-key": env.ANTHROPIC_API_KEY,
      "anthropic-version": ANTHROPIC_VERSION,
    },
  });
  if (!response.ok) {
    throw new Error(`Anthropic models: ${response.status}`);
  }
  const body = (await response.json()) as { data?: AnthropicModel[] };
  return (body.data ?? []).filter((model) => model.lifecycle !== "retired");
};

let cached: { at: number; catalog: Catalog } | null = null;

interface Catalog {
  models: CatalogModel[];
  fetchedAt: string;
  // A provider whose list could not be read, and why; its models are missing.
  errors: string[];
}

/**
 * Every model the two providers offer now, newest first. Read from their live lists, so a model
 * released today can be picked today. Keys never leave the Worker.
 */
export const modelCatalog = async (env: Env): Promise<Catalog> => {
  if (cached && Date.now() - cached.at < CATALOG_TTL_MS) {
    return cached.catalog;
  }
  const [openRouter, anthropic] = await Promise.allSettled([
    openRouterModels(env),
    anthropicModels(env),
  ]);
  const errors = [openRouter, anthropic].flatMap((result) =>
    result.status === "rejected" ? [String(result.reason)] : []
  );
  const resold = openRouter.status === "fulfilled" ? openRouter.value : [];
  const prices = new Map(resold.map((m) => [m.id, priceOf(m.pricing)]));
  const models = [
    ...(anthropic.status === "fulfilled" ? anthropic.value : []).map((m) =>
      fromAnthropic(m, prices)
    ),
    // Anthropic's own models are called directly, and batch variants are not live models.
    ...resold
      .filter(
        (m) => !(m.id.startsWith(ANTHROPIC_PREFIX) || m.id.endsWith(":batch"))
      )
      .map(fromOpenRouter),
  ].toSorted((a, b) => (b.created ?? "").localeCompare(a.created ?? ""));
  const catalog = { models, fetchedAt: new Date().toISOString(), errors };
  if (errors.length === 0) {
    cached = { at: Date.now(), catalog };
  }
  return catalog;
};

const PROBE_TEXT =
  "Officials in Rotterdam said on Tuesday that the port would reopen within a week. Shipping groups disputed the timetable.";
const PROBE_SYSTEM =
  "You read one news passage and answer in the JSON shape asked. Quote exactly, character for character.";
const PROBE_PROMPT = `Passage:\n${PROBE_TEXT}\n\nName the city the passage is about, and quote verbatim the sentence that names it.`;

const probeSchema = z.object({
  city: z.string(),
  quote: z.string(),
});

/**
 * One short structured request to a model, through the gateway, before a version relies on it:
 * whether it answers in the schema, quotes verbatim, and how fast. Recorded as a `probe` call.
 */
const askProbe = async (
  llm: Llm,
  choice: ModelChoice,
  refId: string
): Promise<{
  answer: z.infer<typeof probeSchema> | null;
  error: string | null;
}> => {
  try {
    const answer = await llm.run({
      stage: "probe",
      promptVersion: "probe-1",
      system: PROBE_SYSTEM,
      prompt: PROBE_PROMPT,
      schema: probeSchema,
      refId,
      choice,
    });
    return { answer, error: null };
  } catch (error) {
    return {
      answer: null,
      error: error instanceof Error ? error.message : String(error),
    };
  }
};

export const probeModel = async (env: Env, body: Record<string, unknown>) => {
  const choice = modelChoiceSchema.parse(body);
  const { db, llm } = createServices(env);
  const refId = newId("probe");
  const { answer, error } = await askProbe(llm, choice, refId);
  // The call's own record: tokens, cost, time and each HTTP attempt.
  const calls = await db
    .select()
    .from(llmCall)
    .where(eq(llmCall.refId, refId))
    .orderBy(desc(llmCall.createdAt));
  return {
    answer,
    verbatim: answer ? PROBE_TEXT.includes(answer.quote) : null,
    error,
    calls,
  };
};
