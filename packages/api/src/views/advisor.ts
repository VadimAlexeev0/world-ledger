import type { Database } from "@world-ledger/db";
import { advisorRun, playgroundRun } from "@world-ledger/db/schema/playground";
import { desc, eq, inArray, or } from "drizzle-orm";
import { z } from "zod";

import { transcriptSchema } from "./playground";
import type { Transcript } from "./playground";

// The advisor's runs on a playground run's page (DESIGN.md §14.5): each round's edit, its column and
// its judgement; the advisor's own cost beside its columns'; its sessions' transcripts from R2.

const ADVISOR_PREFIX = "playground/advisor/";
// Advisor runs shown on one run's page.
const MAX_ADVISORS = 20;

const roundSchema = z.object({
  n: z.number(),
  versionId: z.string().nullable(),
  name: z.string().nullable(),
  reason: z.string().nullable(),
  diagnosis: z.string().nullable(),
  premiseHolds: z.boolean().nullable().default(null),
  edits: z
    .array(
      z.object({ part: z.string(), find: z.string(), replace: z.string() })
    )
    .default([]),
  columnId: z.string().nullable(),
  verdict: z.enum(["better", "same", "worse"]).nullable(),
  score: z.number().nullable(),
  goalMet: z.boolean().nullable(),
  reasons: z.string().nullable(),
  failed: z.string().nullable(),
  sessions: z.array(
    z.object({
      id: z.string(),
      role: z.enum(["propose", "judge"]),
      turns: z.number(),
      costUsd: z.number(),
      transcriptKey: z.string().nullable(),
    })
  ),
});

export const advisorSchema = z.object({
  id: z.string(),
  baseRunId: z.string(),
  baseColumnId: z.string(),
  runId: z.string().nullable(),
  agent: z.enum(["reader", "storyEditor", "entityEditor"]),
  goal: z.string(),
  maxRounds: z.number(),
  status: z.enum(["waiting", "running", "done", "failed"]),
  outcome: z.string().nullable(),
  stopRequested: z.boolean(),
  rounds: z.array(roundSchema),
  bestVersionId: z.string().nullable(),
  bestColumnId: z.string().nullable(),
  // The advisor's own sessions, and the columns its rounds ran.
  costUsd: z.number(),
  columnsCostUsd: z.number(),
  createdAt: z.number(),
  endedAt: z.number().nullable(),
});
export type Advisor = z.infer<typeof advisorSchema>;

/** Advisors started from a run, or running their rounds in it, newest first. */
export const loadAdvisors = async (
  db: Database,
  runId: string
): Promise<Advisor[]> => {
  const rows = await db
    .select()
    .from(advisorRun)
    .where(or(eq(advisorRun.baseRunId, runId), eq(advisorRun.runId, runId)))
    .orderBy(desc(advisorRun.createdAt))
    .limit(MAX_ADVISORS);
  const runIds = rows.flatMap((r) => (r.runId ? [r.runId] : []));
  const runs =
    runIds.length === 0
      ? []
      : await db
          .select({ id: playgroundRun.id, cost: playgroundRun.costUsd })
          .from(playgroundRun)
          .where(inArray(playgroundRun.id, runIds));
  return rows.map((r) =>
    advisorSchema.parse({
      ...r,
      columnsCostUsd: runs.find((run) => run.id === r.runId)?.cost ?? 0,
      createdAt: r.createdAt.getTime(),
      endedAt: r.endedAt?.getTime() ?? null,
    })
  );
};

/** One of an advisor's sessions, by the key its round recorded. */
export const loadAdvisorTranscript = async (
  db: Database,
  readObject: (key: string) => Promise<string | null>,
  advisorId: string,
  sessionId: string
): Promise<Transcript | null> => {
  const [row] = await db
    .select({ rounds: advisorRun.rounds })
    .from(advisorRun)
    .where(eq(advisorRun.id, advisorId));
  const key = row?.rounds
    .flatMap((r) => r.sessions)
    .find((s) => s.id === sessionId)?.transcriptKey;
  if (!key?.startsWith(ADVISOR_PREFIX)) {
    return null;
  }
  const text = await readObject(key);
  return text === null ? null : transcriptSchema.parse(JSON.parse(text));
};
