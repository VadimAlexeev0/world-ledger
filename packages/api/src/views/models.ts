import type { Database } from "@world-ledger/db";
import { agentSession, agentTurn } from "@world-ledger/db/schema/ledger";
import { and, gte, sql } from "drizzle-orm";
import { z } from "zod";

// The console's Models page (operations.md): the pipeline's view of jobs, models and providers,
// with what each job cost and how often it ran over the last week, so a change of model can be
// judged by its numbers (findings.md).

const WEEK_MS = 7 * 86_400_000;

const tierSchema = z.object({
  provider: z.string(),
  model: z.string(),
  effort: z.string(),
  maxTokens: z.number(),
});

export const pipelineModelsSchema = z.object({
  providers: z.array(
    z.object({ id: z.string(), label: z.string(), configured: z.boolean() })
  ),
  models: z.array(
    z.object({
      provider: z.string(),
      model: z.string(),
      label: z.string(),
      protocol: z.string(),
      priced: z.boolean(),
    })
  ),
  jobs: z.array(
    z.object({
      key: z.string(),
      agent: z.string(),
      phase: z.string(),
      tier: z.string(),
      current: tierSchema,
      chosen: z.boolean(),
    })
  ),
});

const usageSchema = z.object({
  turns: z.number(),
  sessions: z.number(),
  costUsd: z.number(),
  // The models the job's turns ran on this week, most used first.
  models: z.array(z.string()),
});

export const modelsPageSchema = pipelineModelsSchema.extend({
  jobs: z.array(
    pipelineModelsSchema.shape.jobs.element.extend({ week: usageSchema })
  ),
});

export type ModelsPage = z.infer<typeof modelsPageSchema>;

/** The pipeline's view with each job's last seven days from the turn records. */
export const loadModelsPage = async (
  db: Database,
  pipeline: z.infer<typeof pipelineModelsSchema>,
  now: Date = new Date()
): Promise<ModelsPage> => {
  const rows = await db
    .select({
      agent: agentSession.agent,
      phase: agentTurn.phase,
      model: agentTurn.model,
      turns: sql<number>`count(*)`,
      sessions: sql<number>`count(distinct ${agentTurn.sessionId})`,
      cost: sql<number>`coalesce(sum(${agentTurn.costUsd}), 0)`,
    })
    .from(agentTurn)
    .innerJoin(agentSession, sql`${agentSession.id} = ${agentTurn.sessionId}`)
    .where(and(gte(agentTurn.createdAt, new Date(now.getTime() - WEEK_MS))))
    .groupBy(agentSession.agent, agentTurn.phase, agentTurn.model);
  const byJob = new Map<string, typeof rows>();
  for (const row of rows) {
    const key = `${row.agent}.${row.phase}`;
    byJob.set(key, [...(byJob.get(key) ?? []), row]);
  }
  return {
    ...pipeline,
    jobs: pipeline.jobs.map((job) => {
      const used = (byJob.get(job.key) ?? []).toSorted(
        (a, b) => b.turns - a.turns
      );
      return {
        ...job,
        week: {
          turns: used.reduce((n, r) => n + r.turns, 0),
          sessions: used.reduce((n, r) => n + r.sessions, 0),
          costUsd: used.reduce((n, r) => n + r.cost, 0),
          models: used.map((r) => r.model),
        },
      };
    }),
  };
};
