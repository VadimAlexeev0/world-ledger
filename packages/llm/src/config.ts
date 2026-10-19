import { modelEfforts } from "@world-ledger/db/schema/app";
import type { ModelEffort } from "@world-ledger/db/schema/app";

export const stages = [
  "triage",
  "extract",
  "resolve",
  "dedupe",
  "place",
  "gate",
  "link",
  "narrate",
  "assess",
  "thesis",
  "label",
  "bundle",
  "probe",
] as const;

export type Stage = (typeof stages)[number];

export const efforts = modelEfforts;

export type Effort = ModelEffort;

export const lowerEffort = (effort: Effort): Effort | null =>
  efforts[efforts.indexOf(effort) - 1] ?? null;

export interface StageConfig {
  model: string;
  effort: Effort;
  // Thinking counts toward max_tokens, so budgets leave room for it.
  maxTokens: number;
  // A decision the model marks as low confidence is rerun once at this effort.
  escalatedEffort?: Effort;
}

export const HAIKU = "claude-haiku-5-5";
export const SONNET = "claude-sonnet-5-5";

// Each stage's model is chosen from evaluation results (D29).
export const stageConfig: Record<Stage, StageConfig> = {
  triage: {
    model: HAIKU,
    effort: "low",
    maxTokens: 4000,
  },
  // Dense hard news ran to 29–32k output tokens at medium effort; at 32k a tenth of trial
  // extractions were cut off and redone at low effort. About 280 tokens/s, so 64k fits the timeout.
  extract: {
    model: HAIKU,
    effort: "medium",
    maxTokens: 64_000,
  },
  resolve: {
    model: HAIKU,
    effort: "low",
    maxTokens: 8000,
  },
  // Pairs of entities that share a name, judged in batches by the hourly sweep.
  dedupe: {
    model: HAIKU,
    effort: "medium",
    maxTokens: 16_000,
  },
  // One call per document: placement of every occurrence and linking of every claim.
  place: {
    model: HAIKU,
    effort: "medium",
    maxTokens: 32_000,
  },
  gate: {
    model: HAIKU,
    effort: "high",
    maxTokens: 8000,
  },
  // Only claims placed in parallel on one event are compared, so the call is small.
  link: {
    model: HAIKU,
    effort: "medium",
    maxTokens: 16_000,
  },
  // Trial in1: medium integration plans matched high at about 60% of the cost.
  narrate: {
    model: HAIKU,
    effort: "medium",
    maxTokens: 16_000,
  },
  assess: {
    model: HAIKU,
    effort: "high",
    maxTokens: 32_000,
  },
  thesis: {
    model: HAIKU,
    effort: "medium",
    maxTokens: 8000,
  },
  label: {
    model: SONNET,
    effort: "high",
    maxTokens: 32_000,
  },
  bundle: {
    model: SONNET,
    effort: "high",
    maxTokens: 16_000,
  },
  // A short structured request that checks a model before a version uses it.
  probe: {
    model: HAIKU,
    effort: "low",
    maxTokens: 4000,
  },
};

interface Price {
  input: number;
  output: number;
  cacheRead: number;
  cacheWrite: number;
}

// USD per million tokens, short-prompt tier (prompts stay under 100k tokens).
const prices: Record<string, Price> = {
  [HAIKU]: { input: 0.1, output: 0.5, cacheRead: 0.01, cacheWrite: 0.125 },
  [SONNET]: { input: 2, output: 10, cacheRead: 0.2, cacheWrite: 2.5 },
};

const PER_MILLION = 1_000_000;
// The Message Batches API bills every token at half the standard rate.
export const BATCH_PRICE_SHARE = 0.5;

export interface TokenUsage {
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens: number;
  cacheWriteTokens: number;
}

export const costOf = (model: string, usage: TokenUsage): number => {
  const price = prices[model];
  if (!price) {
    return 0;
  }
  return (
    (usage.inputTokens * price.input +
      usage.outputTokens * price.output +
      usage.cacheReadTokens * price.cacheRead +
      usage.cacheWriteTokens * price.cacheWrite) /
    PER_MILLION
  );
};

// Source text beyond this is cut so every prompt stays in the short-prompt price tier.
export const MAX_DOCUMENT_CHARS = 60_000;
