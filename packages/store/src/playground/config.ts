import {
  EDITOR_PROMPT_VERSION,
  EDITOR_PROMPTS,
} from "@world-ledger/agents/editor/prompt";
import { makeStoryEditorSpec } from "@world-ledger/agents/editor/spec";
import {
  ENTITY_EDITOR_PROMPT_VERSION,
  ENTITY_EDITOR_PROMPTS,
} from "@world-ledger/agents/entity-editor/prompt";
import { makeEntityEditorSpec } from "@world-ledger/agents/entity-editor/spec";
import { isProviderId } from "@world-ledger/agents/harness/providers";
import type {
  AgentSpec,
  RunOptions,
} from "@world-ledger/agents/harness/session";
import type { Tier } from "@world-ledger/agents/harness/tiers";
import type { PrecedentCase } from "@world-ledger/agents/learning/precedents";
import {
  READER_PROMPT_VERSION,
  READER_PROMPTS,
} from "@world-ledger/agents/reader/prompt";
import { makeReaderSpec } from "@world-ledger/agents/reader/spec";
import { z } from "zod";

import { correctableKinds } from "../correct";

// A playground column's configuration (playground.md §2): for each agent, whether it runs, a
// model for all its phases or for one, and prompt parts in place of the shipped ones. Validated
// wherever a column is made, and compiled here into the spec and run options the agents take.

const efforts = ["minimal", "low", "medium", "high", "xhigh", "max"] as const;
// The longest prompt part a version may carry; the shipped ones are a few thousand characters.
const MAX_PART = 60_000;
export const MAX_COLUMNS = 4;

export const modelSchema = z.object({
  // Any provider in the registry (architecture.md §5); one with no key in the stage is refused
  // when the column runs.
  provider: z.string().refine(isProviderId, { message: "Unknown provider" }),
  model: z.string().min(1).max(200),
  effort: z.enum(efforts).optional(),
  maxTokens: z.number().int().min(1000).max(256_000).optional(),
});
export type ModelChoice = z.infer<typeof modelSchema>;

/** Each agent's shipped prompt set and its version, for the prompt editor to start from. */
export const SHIPPED_PROMPTS = {
  reader: { version: READER_PROMPT_VERSION, parts: { ...READER_PROMPTS } },
  storyEditor: { version: EDITOR_PROMPT_VERSION, parts: { ...EDITOR_PROMPTS } },
  entityEditor: {
    version: ENTITY_EDITOR_PROMPT_VERSION,
    parts: { ...ENTITY_EDITOR_PROMPTS },
  },
} as const;
export type PlaygroundAgent = keyof typeof SHIPPED_PROMPTS;
export const playgroundAgents = Object.keys(
  SHIPPED_PROMPTS
) as PlaygroundAgent[];

const PROMPT_PARTS = {
  reader: Object.keys(READER_PROMPTS),
  storyEditor: Object.keys(EDITOR_PROMPTS),
  entityEditor: Object.keys(ENTITY_EDITOR_PROMPTS),
} as const;

const agentSchema = (parts: readonly string[]) =>
  z.object({
    run: z.boolean().default(true),
    // One model for every phase, over the phases' own tiers.
    model: modelSchema.optional(),
    // A model for one phase by its name, over the agent's model.
    phases: z.record(z.string(), modelSchema.partial()).default({}),
    // A prompt revision to run (learning.md §6.1); the live one when absent.
    revision: z.string().max(64).optional(),
    // The owner's precedents, as production shows them (§5); off to see a run without them.
    precedents: z.boolean().default(true),
    // Prompt parts by name, over the revision's.
    prompts: z
      .record(z.string(), z.string().max(MAX_PART))
      .refine((p) => Object.keys(p).every((k) => parts.includes(k)), {
        message: `Prompt parts are ${parts.join(", ")}`,
      })
      .default({}),
  });

export const columnConfigSchema = z.object({
  label: z.string().min(1).max(80),
  // A record whose latest correction is undone on the column's copy before its agents run, so an
  // editor meets what led to the owner's case (learning.md §7).
  revert: z
    .object({ kind: z.enum(correctableKinds), id: z.string().min(1).max(64) })
    .optional(),
  reader: agentSchema(PROMPT_PARTS.reader).default({
    run: true,
    precedents: true,
    phases: {},
    prompts: {},
  }),
  storyEditor: agentSchema(PROMPT_PARTS.storyEditor).default({
    run: true,
    precedents: true,
    phases: {},
    prompts: {},
  }),
  entityEditor: agentSchema(PROMPT_PARTS.entityEditor).default({
    run: true,
    precedents: true,
    phases: {},
    prompts: {},
  }),
});
export type ColumnConfig = z.infer<typeof columnConfigSchema>;
export type ColumnConfigInput = z.input<typeof columnConfigSchema>;
type AgentConfig = ColumnConfig["reader"];

export interface AgentRun<Ctx> {
  spec: AgentSpec<Ctx>;
  options: RunOptions;
}

/** Each phase's tier settings: the agent's model, then the phase's own, over the phase's tier. */
const optionsOf = <Ctx>(
  spec: AgentSpec<Ctx>,
  agent: AgentConfig
): RunOptions => {
  if (!agent.model && Object.keys(agent.phases).length === 0) {
    return {};
  }
  const tiers: Record<string, Partial<Tier>> = {};
  for (const phase of spec.phases) {
    tiers[phase.name] = { ...agent.model, ...agent.phases[phase.name] };
  }
  return { tiers };
};

/** Each agent's prompt parts a column starts from: the revisions it runs, or the live ones. */
export type ColumnBase = Record<PlaygroundAgent, Record<string, string>>;

/** The specs and options a column's agents run with: its base prompts, its parts over them. */
export const compileColumn = (
  config: ColumnConfig,
  base: Partial<ColumnBase> = {}
) => {
  const prompts = {
    reader: { ...base.reader, ...config.reader.prompts },
    storyEditor: { ...base.storyEditor, ...config.storyEditor.prompts },
    entityEditor: { ...base.entityEditor, ...config.entityEditor.prompts },
  };
  const reader = makeReaderSpec({ prompts: prompts.reader });
  const storyEditor = makeStoryEditorSpec({ prompts: prompts.storyEditor });
  const entityEditor = makeEntityEditorSpec({
    prompts: prompts.entityEditor,
  });
  // A session's own spec, with the precedents production would show it.
  const none: readonly PrecedentCase[] = [];
  return {
    reader: {
      spec: reader,
      options: optionsOf(reader, config.reader),
      precedents: config.reader.precedents,
      with: (precedents = none) =>
        makeReaderSpec({ prompts: prompts.reader, precedents }),
    },
    storyEditor: {
      spec: storyEditor,
      options: optionsOf(storyEditor, config.storyEditor),
      precedents: config.storyEditor.precedents,
      with: (precedents = none) =>
        makeStoryEditorSpec({ prompts: prompts.storyEditor, precedents }),
    },
    entityEditor: {
      spec: entityEditor,
      options: optionsOf(entityEditor, config.entityEditor),
      precedents: config.entityEditor.precedents,
      with: (precedents = none) =>
        makeEntityEditorSpec({ prompts: prompts.entityEditor, precedents }),
    },
  };
};
