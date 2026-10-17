export const stages = [
  "triage",
  "extract",
  "resolve",
  "match",
  "gate",
  "integrate",
  "assess",
  "thesis",
  "label",
  "bundle",
] as const;

export type Stage = (typeof stages)[number];

export type Effort = "low" | "medium" | "high" | "xhigh" | "max";

export interface StageConfig {
  model: string;
  effort: Effort;
  // Thinking counts toward max_tokens, so budgets leave room for it.
  maxTokens: number;
  // Used once when the primary model refuses.
  fallbackModel: string | null;
}

export const HAIKU = "claude-haiku-5-5";
export const SONNET = "claude-sonnet-5-5";

// Each stage's model is chosen from evaluation results (D29).
export const stageConfig: Record<Stage, StageConfig> = {
  triage: {
    model: HAIKU,
    effort: "low",
    maxTokens: 4000,
    fallbackModel: SONNET,
  },
  extract: {
    model: HAIKU,
    effort: "medium",
    maxTokens: 32_000,
    fallbackModel: SONNET,
  },
  resolve: {
    model: HAIKU,
    effort: "low",
    maxTokens: 8000,
    fallbackModel: SONNET,
  },
  match: {
    model: HAIKU,
    effort: "high",
    maxTokens: 16_000,
    fallbackModel: SONNET,
  },
  gate: {
    model: HAIKU,
    effort: "high",
    maxTokens: 8000,
    fallbackModel: SONNET,
  },
  integrate: {
    model: HAIKU,
    effort: "high",
    maxTokens: 32_000,
    fallbackModel: SONNET,
  },
  assess: {
    model: HAIKU,
    effort: "high",
    maxTokens: 24_000,
    fallbackModel: SONNET,
  },
  thesis: {
    model: HAIKU,
    effort: "medium",
    maxTokens: 8000,
    fallbackModel: SONNET,
  },
  label: {
    model: SONNET,
    effort: "high",
    maxTokens: 32_000,
    fallbackModel: null,
  },
  bundle: {
    model: SONNET,
    effort: "high",
    maxTokens: 16_000,
    fallbackModel: null,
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
  [SONNET]: { input: 3, output: 15, cacheRead: 0.3, cacheWrite: 3.75 },
};

const PER_MILLION = 1_000_000;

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
