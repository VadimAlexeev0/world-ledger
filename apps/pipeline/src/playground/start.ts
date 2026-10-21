import { createDb } from "@world-ledger/db";
import type { Database } from "@world-ledger/db";
import { document } from "@world-ledger/db/schema/ingest";
import { entity, story } from "@world-ledger/db/schema/ledger";
import { playgroundColumn } from "@world-ledger/db/schema/playground";
import {
  MAX_ADVISOR_ROUNDS,
  createAdvisor,
  requestAdvisorStop,
} from "@world-ledger/store/playground/advisor";
import {
  MAX_COLUMNS,
  columnConfigSchema,
} from "@world-ledger/store/playground/config";
import type { PlaygroundAgent } from "@world-ledger/store/playground/config";
import { createRun } from "@world-ledger/store/playground/records";
import type {
  NewRun,
  PlaygroundSubject,
} from "@world-ledger/store/playground/records";
import { eq } from "drizzle-orm";

import { ADVISOR_WAKE } from "./advisor-wake";

// Starting a playground run (PLAYGROUND-PLAN.md §3): the subject checked, the run and its columns
// recorded, and its Workflow started. Called from the owner request now, and from the console later.

/**
 * Why a subject cannot be run, or null. A document must be one production has not read: filing is
 * once per document, so the scratch ledger would hand back production's first reading.
 */
const refusal = async (
  db: Database,
  subject: PlaygroundSubject
): Promise<string | null> => {
  if (subject.kind === "document") {
    const [row] = await db
      .select({ status: document.status, bodyKey: document.bodyKey })
      .from(document)
      .where(eq(document.id, subject.id));
    if (!row) {
      return "No such document";
    }
    if (row.status !== "fetched" || !row.bodyKey) {
      return `The document is ${row.status}: the playground reads documents production has not read`;
    }
    return null;
  }
  const [row] =
    subject.kind === "story"
      ? await db
          .select({ merged: story.mergedInto })
          .from(story)
          .where(eq(story.id, subject.id))
      : await db
          .select({ merged: entity.mergedInto })
          .from(entity)
          .where(eq(entity.id, subject.id));
  if (!row) {
    return `No such ${subject.kind}`;
  }
  return row.merged
    ? `The ${subject.kind} was merged into ${row.merged}`
    : null;
};

/** Records a run and starts it; refused when its subject cannot be run or it has no columns. */
export const startPlayground = async (
  env: Env,
  run: NewRun
): Promise<{ runId: string; columns: string[] } | { refused: string }> => {
  const db = createDb(env);
  if (run.columns.length === 0 || run.columns.length > MAX_COLUMNS) {
    return { refused: `A run has 1 to ${MAX_COLUMNS} columns` };
  }
  const why = await refusal(db, run.subject);
  if (why) {
    return { refused: why };
  }
  const { runId, columns } = await createRun(db, run);
  await env.PLAYGROUND_RUN.create({ id: runId, params: { runId } });
  return { runId, columns: columns.map((c) => c.id) };
};

export interface NewAdvisor {
  baseColumnId: string;
  agent: PlaygroundAgent;
  goal: string;
  maxRounds: number;
  startedBy: string;
}

/** Records an advisor run and starts it; refused when its column has not finished or ran no such agent. */
export const startAdvisor = async (
  env: Env,
  advisor: NewAdvisor
): Promise<{ advisorId: string } | { refused: string }> => {
  const db = createDb(env);
  const [column] = await db
    .select({
      runId: playgroundColumn.runId,
      status: playgroundColumn.status,
      config: playgroundColumn.config,
    })
    .from(playgroundColumn)
    .where(eq(playgroundColumn.id, advisor.baseColumnId));
  if (!column) {
    return { refused: "No such column" };
  }
  if (column.status !== "done") {
    return { refused: "The advisor starts from a finished column" };
  }
  if (!columnConfigSchema.parse(column.config)[advisor.agent].run) {
    return { refused: "The column did not run that agent" };
  }
  if (advisor.maxRounds < 1 || advisor.maxRounds > MAX_ADVISOR_ROUNDS) {
    return { refused: `An advisor runs 1 to ${MAX_ADVISOR_ROUNDS} rounds` };
  }
  const advisorId = await createAdvisor(db, {
    ...advisor,
    baseRunId: column.runId,
  });
  await env.ADVISOR_RUN.create({ id: advisorId, params: { advisorId } });
  return { advisorId };
};

/** Asks an advisor to stop after what it is doing, and wakes it if it is waiting on a column. */
export const stopAdvisor = async (
  env: Env,
  advisorId: string
): Promise<{ ok: true }> => {
  await requestAdvisorStop(createDb(env), advisorId);
  try {
    const instance = await env.ADVISOR_RUN.get(advisorId);
    await instance.sendEvent({ type: ADVISOR_WAKE, payload: "stop" });
  } catch {
    // It ended already, or looks for itself at its next step.
  }
  return { ok: true };
};
