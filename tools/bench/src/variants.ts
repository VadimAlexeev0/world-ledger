// The settings the benchmark compares. Each changes one thing from `base` (the reader as it ships),
// so a difference in cost or quality has one cause.
import type { Effort } from "@world-ledger/agents/harness/model";
import type {
  AgentSpec,
  RunOptions,
} from "@world-ledger/agents/harness/session";
import type { Tier } from "@world-ledger/agents/harness/tiers";
import type { ReaderContext } from "@world-ledger/agents/reader/ports";
import { makeReaderSpec } from "@world-ledger/agents/reader/spec";

import { READER_SYSTEM_V1, READ_V1 } from "./prompt-v1";
import { READER_SYSTEM_V2, READ_V2 } from "./prompt-v2";
import { READER_SYSTEM_V3, READ_V3 } from "./prompt-v3";
import { READER_SYSTEM_V4, READ_V4 } from "./prompt-v4";

export interface Variant {
  name: string;
  about: string;
  options?: RunOptions;
  // More OpenRouter request fields: plugins, provider preferences.
  extra?: Record<string, unknown>;
  spec?: AgentSpec<ReaderContext>;
}

const HEALING = { plugins: [{ id: "response-healing" }] };
const HAIKU = "claude-haiku-5-5";
const SONNET = "claude-sonnet-5-5";
const OPUS = "claude-opus-5-5";

const withoutCheck = (
  spec: AgentSpec<ReaderContext>
): AgentSpec<ReaderContext> => ({
  ...spec,
  phases: spec.phases.filter((p) => p.name !== "check"),
});

const onClaude = (
  model: string,
  effort: Effort,
  maxTokens: number
): Partial<Tier> => ({
  provider: "anthropic",
  model,
  effort,
  maxTokens,
});

/**
 * Every phase on one Claude model, direct through the gateway, at one effort for the session: a
 * change of effort between requests drops the cached conversation.
 */
const claude = (model: string, effort: Effort): RunOptions => ({
  tiers: {
    scope: onClaude(model, effort, 16_000),
    read: onClaude(model, effort, 64_000),
    file: onClaude(model, effort, 32_000),
    check: onClaude(model, effort, 64_000),
  },
});
const haiku = (effort: Effort): RunOptions => claude(HAIKU, effort);

export const variants: Variant[] = [
  {
    name: "base",
    about:
      "As it ships: prompt reader-5, code's notices in the check, Muse at high effort",
  },
  {
    name: "v4",
    about:
      "Prompt reader-4, before the 21 Oct fixes to rules 11, 19, 27 and 29 (same notices)",
    spec: makeReaderSpec({
      prompts: { system: READER_SYSTEM_V4, read: READ_V4 },
    }),
  },
  {
    name: "v1",
    about:
      "Prompt reader-1, no notices (the check layout and questions are the new ones)",
    spec: makeReaderSpec({
      notices: false,
      prompts: { system: READER_SYSTEM_V1, read: READ_V1 },
    }),
  },
  {
    name: "v2",
    about: "Prompt reader-2, no notices",
    spec: makeReaderSpec({
      notices: false,
      prompts: { system: READER_SYSTEM_V2, read: READ_V2 },
    }),
  },
  {
    name: "v3",
    about: "Prompt reader-3, with notices (the round 4 base)",
    spec: makeReaderSpec({
      prompts: { system: READER_SYSTEM_V3, read: READ_V3 },
    }),
  },
  {
    name: "haiku-low-v3",
    about: "Claude Haiku 5.5, low effort, prompt reader-3",
    options: haiku("low"),
    spec: makeReaderSpec({
      prompts: { system: READER_SYSTEM_V3, read: READ_V3 },
    }),
  },
  {
    name: "v3-plain",
    about: "Prompt reader-3, no notices",
    spec: makeReaderSpec({ notices: false }),
  },
  {
    name: "read-medium",
    about: "Read at medium effort",
    options: { tiers: { read: { effort: "medium" } } },
  },
  {
    name: "read-xhigh",
    about: "Read at xhigh effort",
    options: { tiers: { read: { effort: "xhigh" } } },
  },
  {
    name: "light-tail",
    about: "Read high; file and check at medium",
    options: {
      tiers: { file: { effort: "medium" }, check: { effort: "medium" } },
    },
  },
  {
    name: "no-check",
    about: "No self-check phase: what the check adds",
    spec: withoutCheck(makeReaderSpec()),
  },
  {
    name: "reasoning-none",
    about:
      "No reasoning sent back at all: the most stable prefix for the cache",
    options: { reasoning: "none" },
  },
  {
    name: "reasoning-all",
    about: "All earlier reasoning sent back every turn",
    options: { reasoning: "all" },
  },
  {
    name: "structured",
    about:
      "Phases without lookups answer as JSON (response_format), not tool calls",
    options: { structured: true },
  },
  {
    name: "structured-healing",
    about: "Structured, with OpenRouter's response-healing plugin",
    options: { structured: true },
    extra: HEALING,
  },
  {
    name: "haiku-medium",
    about: "Claude Haiku 5.5 for every phase, medium effort",
    options: haiku("medium"),
  },
  {
    name: "haiku-high",
    about: "Claude Haiku 5.5 for every phase, high effort",
    options: haiku("high"),
  },
  {
    name: "haiku-low",
    about: "Claude Haiku 5.5 for every phase, low effort",
    options: haiku("low"),
  },
  {
    name: "edit",
    about: "Muse, self-check by edits verified after every call",
    spec: makeReaderSpec({ check: "edit" }),
  },
  {
    name: "haiku-low-edit",
    about:
      "Claude Haiku 5.5 low, self-check by edits verified after every call",
    options: haiku("low"),
    spec: makeReaderSpec({ check: "edit" }),
  },
  {
    name: "sonnet-medium",
    about:
      "Claude Sonnet 5.5 for every phase, medium effort: a candidate for seeding the ledger",
    options: claude(SONNET, "medium"),
  },
  {
    name: "opus-medium",
    about:
      "Claude Opus 5.5 for every phase, medium effort: the ceiling, and a candidate for seeding",
    options: claude(OPUS, "medium"),
  },
  {
    name: "haiku-structured",
    about:
      "Claude Haiku 5.5, medium, phases without lookups as structured output",
    options: { ...haiku("medium"), structured: true },
  },
];

export const variantNamed = (name: string): Variant => {
  const found = variants.find((v) => v.name === name);
  if (!found) {
    throw new Error(
      `no variant ${name}; known: ${variants.map((v) => v.name).join(", ")}`
    );
  }
  return found;
};
