import type { Agent } from "@world-ledger/domain/vocabulary";
import { z } from "zod";

import { advisorJudgeSpec, advisorProposeSpec } from "./advisor/spec";
import { sampleSpec } from "./auditor/sample";
import { auditorSpec } from "./auditor/spec";
import { storyEditorSpec } from "./editor/spec";
import { entityEditorSpec } from "./entity-editor/spec";
import { catalogueModel } from "./harness/catalogue";
import type { Choices } from "./harness/model";
import { unusable } from "./harness/providers";
import type { AgentSpec } from "./harness/session";
import { tiers } from "./harness/tiers";
import type { Tier, TierName } from "./harness/tiers";
import { readerSpec } from "./reader/spec";
import { replayJudgeSpec, teacherSpec } from "./teacher/spec";

// A job is one phase of one agent: "reader.read", "story_editor.write" (architecture.md §5). Each
// runs on its tier's model unless the owner chose another for it in the console (owner, 8 Dec
// 2026: "choose right model for each"). Phases of one agent with the same name share a job.

export interface Job {
  key: string;
  agent: Agent;
  phase: string;
  tier: TierName;
}

export const jobKey = (agent: Agent, phase: string): string =>
  `${agent}.${phase}`;

const SPECS: readonly AgentSpec<never>[] = [
  readerSpec,
  storyEditorSpec,
  entityEditorSpec,
  auditorSpec,
  sampleSpec,
  advisorProposeSpec,
  advisorJudgeSpec,
  teacherSpec,
  replayJudgeSpec,
] as unknown as AgentSpec<never>[];

const listJobs = (): Job[] => {
  const jobs = new Map<string, Job>();
  for (const spec of SPECS) {
    for (const phase of spec.phases) {
      const key = jobKey(spec.agent, phase.name);
      if (!jobs.has(key)) {
        jobs.set(key, {
          key,
          agent: spec.agent,
          phase: phase.name,
          tier: phase.tier,
        });
      }
    }
  }
  return [...jobs.values()];
};

export const JOBS: readonly Job[] = listJobs();

const jobOf = (key: string) => JOBS.find((j) => j.key === key);

/** What a job runs on: its tier's default under the owner's choice. */
export const resolveJob = (key: string, choices: Choices = {}): Tier => {
  const job = jobOf(key);
  if (!job) {
    throw new Error(`unknown job ${key}`);
  }
  return { ...tiers[job.tier], ...choices[key] } as Tier;
};

const effortSchema = z.enum([
  "minimal",
  "low",
  "medium",
  "high",
  "xhigh",
  "max",
]);

export const choiceSchema = z.object({
  provider: z.string(),
  model: z.string(),
  effort: effortSchema,
  maxTokens: z.number().int().positive(),
});

export type Choice = z.infer<typeof choiceSchema>;

export const choicesSchema = z.record(z.string(), choiceSchema);

/** Why a choice cannot be saved for a job, or null when it can. */
export const choiceProblem = (key: string, choice: Choice): string | null => {
  if (!jobOf(key)) {
    return `unknown job ${key}`;
  }
  if (!catalogueModel(choice.provider, choice.model)) {
    return `${choice.model} on ${choice.provider} is not in catalogue.ts`;
  }
  return unusable(choice.provider, choice.model);
};

/** The saved choices that still apply: a job or model since removed falls back to its default. */
export const liveChoices = (saved: unknown): Choices => {
  const parsed = choicesSchema.safeParse(saved);
  if (!parsed.success) {
    return {};
  }
  return Object.fromEntries(
    Object.entries(parsed.data).filter(
      ([key, choice]) => choiceProblem(key, choice) === null
    )
  ) as Choices;
};
