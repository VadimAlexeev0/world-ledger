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

export type TierProfile = Partial<Record<TierName, Tier>>;

const DEEPSEEK_FLASH = "deepseek/deepseek-v4.1-flash";

/**
 * Stages that run their own graph on other models (ARCHITECTURE.md §5), chosen by the stage's
 * MODEL_PROFILE. A profile names only the tiers it moves; the rest run as above.
 */
export const profiles = {
  // The Command Code graph (owner, 24 Oct): DeepSeek V4.1 Flash, on the GOAT plan's credit, reads,
  // files and judges. Haiku still writes, on Anthropic, and the auditor stays on Opus. Low effort
  // caches apart from medium and high, so the scope runs at medium and its prefix serves the read
  // (FINDINGS.md §3).
  commandcode: {
    quick: {
      ...tiers.quick,
      provider: "commandcode",
      model: DEEPSEEK_FLASH,
      effort: "medium",
    },
    work: { ...tiers.work, provider: "commandcode", model: DEEPSEEK_FLASH },
  },
} as const satisfies Record<string, TierProfile>;

export type ProfileName = keyof typeof profiles;

/** The profile a stage names, if it names one this code knows. */
export const profileOf = (name?: string): TierProfile | undefined =>
  name && Object.hasOwn(profiles, name)
    ? profiles[name as ProfileName]
    : undefined;
