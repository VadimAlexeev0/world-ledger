import { MODELS } from "@world-ledger/agents/harness/catalogue";
import { PROVIDERS, providerIds } from "@world-ledger/agents/harness/providers";
import { JOBS, choiceProblem, resolveJob } from "@world-ledger/agents/jobs";
import type { Choice } from "@world-ledger/agents/jobs";
import { createDb } from "@world-ledger/db";

import { loadChoices, providerAccess } from "./reader/context";

// The console's Models page (operations.md): every job, what it runs on and whether the owner moved
// it, the models on offer and which providers this stage holds a key for. The API saves a choice
// only after the pipeline, which knows the catalogue, has checked it (dependency flow, AGENTS.md).

export const modelsView = async (env: Env) => {
  const choices = await loadChoices(createDb(env));
  const access = providerAccess(env);
  return {
    providers: providerIds.map((id) => ({
      id,
      label: PROVIDERS[id].label,
      configured: Boolean(access[id]),
    })),
    models: MODELS.map((m) => ({
      provider: m.provider,
      model: m.model,
      label: m.label,
      protocol: m.protocol,
      priced: Boolean(m.price) || PROVIDERS[m.provider].reportsCost,
    })),
    jobs: JOBS.map((job) => ({
      key: job.key,
      agent: job.agent,
      phase: job.phase,
      tier: job.tier,
      current: resolveJob(job.key, choices),
      chosen: Boolean(choices[job.key]),
    })),
  };
};

/** Why a choice cannot be saved, or null; a provider the stage has no key for counts too. */
export const checkChoice = (env: Env, key: string, choice: Choice) =>
  choiceProblem(key, choice) ??
  (providerAccess(env)[choice.provider as keyof typeof PROVIDERS]
    ? null
    : `this stage has no key for ${choice.provider}`);
