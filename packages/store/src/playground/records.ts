import type { Usage } from "@world-ledger/agents/harness/model";
import type { Database } from "@world-ledger/db";
import {
  playgroundColumn,
  playgroundRun,
  playgroundSession,
} from "@world-ledger/db/schema/playground";
import { newId } from "@world-ledger/domain/ids";
import { and, eq, inArray, sql } from "drizzle-orm";

import { columnConfigSchema } from "./config";
import type { ColumnConfig, ColumnConfigInput } from "./config";

// The playground's index in production's D1 (PLAYGROUND-PLAN.md §4.1): runs, their columns and
// each column's agent sessions, with their figures as they go. Transcripts and outputs are in R2.

export type PlaygroundSubject =
  | { kind: "document"; id: string }
  | { kind: "story"; id: string }
  | { kind: "entity"; id: string };

export interface NewRun {
  subject: PlaygroundSubject;
  columns: ColumnConfigInput[];
  startedBy: string;
  note?: string | null;
}

/** A run and its columns, waiting for their Workflows; the columns' configurations validated. */
export const createRun = async (
  db: Database,
  run: NewRun
): Promise<{
  runId: string;
  columns: { id: string; config: ColumnConfig }[];
}> => {
  const runId = newId("pg");
  const columns = run.columns.map((input) => ({
    id: newId("pgc"),
    config: columnConfigSchema.parse(input),
  }));
  await db.batch([
    db.insert(playgroundRun).values({
      id: runId,
      subjectKind: run.subject.kind,
      subjectId: run.subject.id,
      startedBy: run.startedBy,
      note: run.note ?? null,
    }),
    ...columns.map((c, position) =>
      db.insert(playgroundColumn).values({
        id: c.id,
        runId,
        position,
        label: c.config.label,
        config: c.config,
      })
    ),
  ]);
  return { runId, columns };
};

export const setRunSnapshot = (
  db: Database,
  runId: string,
  snapshotId: string
) =>
  db
    .update(playgroundRun)
    .set({ snapshotId, status: "running" })
    .where(eq(playgroundRun.id, runId));

export const startColumn = (db: Database, columnId: string, seed: unknown) =>
  db
    .update(playgroundColumn)
    .set({ status: "running", seed, startedAt: new Date() })
    .where(eq(playgroundColumn.id, columnId));

/** A column's end; the run ends with its last column, its cost the columns' sum. */
export const endColumn = async (
  db: Database,
  columnId: string,
  end: {
    status: "done" | "failed";
    outcome: string;
    outputsKey: string | null;
  }
): Promise<void> => {
  const [column] = await db
    .select({ runId: playgroundColumn.runId })
    .from(playgroundColumn)
    .where(eq(playgroundColumn.id, columnId));
  if (!column) {
    return;
  }
  const [totals] = await db
    .select({
      turns: sql<number>`coalesce(sum(${playgroundSession.turns}), 0)`,
      cost: sql<number>`coalesce(sum(${playgroundSession.costUsd}), 0)`,
    })
    .from(playgroundSession)
    .where(eq(playgroundSession.columnId, columnId));
  await db
    .update(playgroundColumn)
    .set({
      status: end.status,
      outcome: end.outcome,
      outputsKey: end.outputsKey,
      turns: Number(totals?.turns ?? 0),
      costUsd: Number(totals?.cost ?? 0),
      endedAt: new Date(),
    })
    .where(eq(playgroundColumn.id, columnId));
  const columns = await db
    .select({ status: playgroundColumn.status, cost: playgroundColumn.costUsd })
    .from(playgroundColumn)
    .where(eq(playgroundColumn.runId, column.runId));
  const open = columns.some(
    (c) => c.status === "waiting" || c.status === "running"
  );
  await db
    .update(playgroundRun)
    .set({
      costUsd: columns.reduce((sum, c) => sum + c.cost, 0),
      ...(open
        ? {}
        : {
            status: columns.every((c) => c.status === "failed")
              ? "failed"
              : "done",
            endedAt: new Date(),
          }),
    })
    .where(eq(playgroundRun.id, column.runId));
};

export const openPlaygroundSession = (
  db: Database,
  session: {
    id: string;
    columnId: string;
    agent: string;
    subjectKind: string;
    subjectId: string;
    subjectName: string | null;
  }
) => db.insert(playgroundSession).values(session).onConflictDoNothing();

/** A session's figures after each turn, so the tab follows it as it runs. */
export const recordPlaygroundTurn = (
  db: Database,
  sessionId: string,
  model: string,
  turns: number,
  totals: Usage
) =>
  db
    .update(playgroundSession)
    .set({
      model,
      turns,
      inputTokens: totals.inputTokens,
      outputTokens: totals.outputTokens,
      costUsd: totals.costUsd,
    })
    .where(eq(playgroundSession.id, sessionId));

export const closePlaygroundSession = (
  db: Database,
  sessionId: string,
  end: {
    status: "done" | "failed";
    outcome: string;
    transcriptKey: string | null;
  }
) =>
  db
    .update(playgroundSession)
    .set({ ...end, endedAt: new Date() })
    .where(eq(playgroundSession.id, sessionId));

/** Columns still marked running whose Workflow ended without saying so are failed with why. */
export const failColumns = (db: Database, ids: string[], outcome: string) =>
  ids.length === 0
    ? Promise.resolve()
    : db
        .update(playgroundColumn)
        .set({ status: "failed", outcome, endedAt: new Date() })
        .where(
          and(
            inArray(playgroundColumn.id, ids),
            inArray(playgroundColumn.status, ["waiting", "running"])
          )
        );
