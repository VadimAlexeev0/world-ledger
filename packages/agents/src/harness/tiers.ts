import type { Effort } from "./model";
import type { ProviderId } from "./providers";

// Which model does what by default (architecture.md §5). Every phase names a tier; the owner can
// move any one job to another model or provider from the console (jobs.ts), over these.

export interface Tier {
  provider: ProviderId;
  model: string;
  effort: Effort;
  // A guard against a runaway answer, not a budget: only tokens produced are paid for, and
  // submissions come in parts, so no answer needs to be long. Thinking counts toward it.
  maxTokens: number;
}

// Everything on Command Code, the plan the owner already pays for (owner, 8 Dec 2026: "use command
// code models first and can switch to another provider later"). DeepSeek V4.1 Flash read and filed
// on the cc stage in October at about $0.019 a document (findings.md §3).
const DEEPSEEK_FLASH = "deepseek/deepseek-v4.1-flash";

export const tiers = {
  // Scope checks and other quick calls. Low effort: medium saved $0.0004 a read and once reasoned
  // 19k tokens over a scope (findings.md §3).
  quick: {
    provider: "commandcode",
    model: DEEPSEEK_FLASH,
    effort: "low",
    maxTokens: 32_000,
  },
  // Reading, filing, judging.
  work: {
    provider: "commandcode",
    model: DEEPSEEK_FLASH,
    effort: "high",
    maxTokens: 128_000,
  },
  // The story editor's writing and its self-check (owner, 21 Oct: Haiku, at the medium effort the
  // writing benchmark measured), now through Command Code.
  write: {
    provider: "commandcode",
    model: "claude-haiku-5-5",
    effort: "medium",
    maxTokens: 64_000,
  },
  // The auditor, the advisor and the teacher (owner, 20 Oct): a different family from the agents
  // they check. They run only when the owner starts them.
  audit: {
    provider: "commandcode",
    model: "claude-opus-5-5",
    effort: "medium",
    maxTokens: 32_000,
  },
} as const satisfies Record<string, Tier>;

export type TierName = keyof typeof tiers;
