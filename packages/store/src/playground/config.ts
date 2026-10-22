import {
  EDITOR_PROMPT_VERSION,
  EDITOR_PROMPTS,
} from "@world-ledger/agent/editor/prompt";
import { makeStoryEditorSpec } from "@world-ledger/agent/editor/spec";
import {
  ENTITY_EDITOR_PROMPT_VERSION,
  ENTITY_EDITOR_PROMPTS,
} from "@world-ledger/agent/entity-editor/prompt";
import { makeEntityEditorSpec } from "@world-ledger/agent/entity-editor/spec";
import {
  READER_PROMPT_VERSION,
  READER_PROMPTS,
} from "@world-ledger/agent/reader/prompt";
import { makeReaderSpec } from "@world-ledger/agent/reader/spec";
import type { AgentSpec, RunOptions } from "@world-ledger/agent/session";
import type { Tier } from "@world-ledger/agent/tiers";
import { z } from "zod";

// A playground column's configuration (PLAYGROUND-PLAN.md §2): for each agent, whether it runs, a
// model for all its phases or for one, and prompt parts in place of the shipped ones. Validated
// wherever a column is made, and compiled here into the spec and run options the agents take.

const efforts = ["minimal", "low", "medium", "high", "xhigh", "max"] as const;
// The longest prompt part a version may carry; the shipped ones are a few thousand characters.
const MAX_PART = 60_000;
export const MAX_COLUMNS = 4;

export const modelSchema = z.object({
  provider: z.enum(["openrouter", "anthropic"]),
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
    // A prompt revision to run (LEARNING-PLAN.md §6.1); the live one when absent.
    revision: z.string().max(64).optional(),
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
  reader: agentSchema(PROMPT_PARTS.reader).default({
    run: true,
    phases: {},
    prompts: {},
  }),
  storyEditor: agentSchema(PROMPT_PARTS.storyEditor).default({
    run: true,
    phases: {},
    prompts: {},
  }),
  entityEditor: agentSchema(PROMPT_PARTS.entityEditor).default({
    run: true,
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
  const reader = makeReaderSpec({
    prompts: { ...base.reader, ...config.reader.prompts },
  });
  const storyEditor = makeStoryEditorSpec({
    prompts: { ...base.storyEditor, ...config.storyEditor.prompts },
  });
  const entityEditor = makeEntityEditorSpec({
    prompts: { ...base.entityEditor, ...config.entityEditor.prompts },
  });
  return {
    reader: { spec: reader, options: optionsOf(reader, config.reader) },
    storyEditor: {
      spec: storyEditor,
      options: optionsOf(storyEditor, config.storyEditor),
    },
    entityEditor: {
      spec: entityEditor,
      options: optionsOf(entityEditor, config.entityEditor),
    },
  };
};
