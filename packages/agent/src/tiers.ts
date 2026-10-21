import type { Effort, Provider } from "./model";

// Which model does what (ARCHITECTURE.md §5). One place, so a model change is one edit.

export interface Tier {
  provider: Provider;
  model: string;
  effort: Effort;
  // A guard against a runaway answer, not a budget: only tokens produced are paid for, and
  // submissions come in parts, so no answer needs to be long. Thinking counts toward it.
  maxTokens: number;
}

const MUSE = "meta/muse-spark-1.3-contributor";

export const tiers = {
  // Scope checks and other quick calls.
  quick: {
    provider: "openrouter",
    model: MUSE,
    effort: "low",
    maxTokens: 32_000,
  },
  // Reading, filing, judging and writing.
  work: {
    provider: "openrouter",
    model: MUSE,
    effort: "high",
    maxTokens: 128_000,
  },
  // The story editor's writing and its self-check (owner, 21 Oct: Haiku, on Anthropic through the
  // gateway, at the medium effort the writing benchmark measured). Its judging stays on work.
  write: {
    provider: "anthropic",
    model: "claude-haiku-5-5",
    effort: "medium",
    maxTokens: 64_000,
  },
  // The auditor (owner, 20 Oct: Anthropic, direct through the gateway): a different family from
  // the agents it checks.
  audit: {
    provider: "anthropic",
    model: "claude-opus-5-5",
    effort: "medium",
    maxTokens: 32_000,
  },
} as const satisfies Record<string, Tier>;

export type TierName = keyof typeof tiers;
