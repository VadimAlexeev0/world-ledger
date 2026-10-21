import type { Database } from "@world-ledger/db";
import {
  advisorRun,
  playgroundColumn,
  playgroundRun,
  promptVersion,
} from "@world-ledger/db/schema/playground";
import type { AdvisorRound } from "@world-ledger/db/schema/playground";
import { newId } from "@world-ledger/ledger/ids";
import { count, eq } from "drizzle-orm";

import { SHIPPED_PROMPTS, columnConfigSchema } from "./config";
import type { ColumnConfig, PlaygroundAgent } from "./config";
import type { PlaygroundSubject } from "./records";

// The advisor's records (PLAYGROUND-PLAN.md §3.4): its run, the prompt versions it saves, and the
// columns its rounds add to a playground run of its own.

export const MAX_ADVISOR_ROUNDS = 8;
export const DEFAULT_ADVISOR_ROUNDS = 4;

/** Saves a prompt version, keeping only the parts that differ from the shipped text. */
export const savePromptVersion = async (
  db: Database,
  version: {
    agent: PlaygroundAgent;
    name: string;
    parts: Record<string, string>;
    author: string;
    reason: string | null;
  }
): Promise<{ id: string; parts: Record<string, string> }> => {
  const shipped = SHIPPED_PROMPTS[version.agent];
  const shippedParts: Record<string, string> = shipped.parts;
  const parts = Object.fromEntries(
    Object.entries(version.parts).filter(
      ([name, text]) => name in shippedParts && text !== shippedParts[name]
    )
  );
  const id = newId("pv");
  await db.insert(promptVersion).values({
    id,
    agent: version.agent,
    name: version.name,
    parent: shipped.version,
    parts,
    author: version.author,
    reason: version.reason,
  });
  return { id, parts };
};

export const createAdvisor = async (
  db: Database,
  advisor: {
    baseRunId: string;
    baseColumnId: string;
    agent: PlaygroundAgent;
    goal: string;
    maxRounds: number;
    startedBy: string;
  }
): Promise<string> => {
  const id = newId("adv");
  await db.insert(advisorRun).values({ id, ...advisor });
  return id;
};

/** The playground run the advisor's columns run in: the base run's subject and snapshot. */
export const openAdvisorRun = async (
  db: Database,
  advisorId: string,
  base: { subject: PlaygroundSubject; snapshotId: string; note: string }
): Promise<string> => {
  const runId = newId("pg");
  await db.batch([
    db.insert(playgroundRun).values({
      id: runId,
      subjectKind: base.subject.kind,
      subjectId: base.subject.id,
      snapshotId: base.snapshotId,
      startedBy: advisorId,
      note: base.note,
      status: "running",
    }),
    db
      .update(advisorRun)
      .set({ runId, status: "running" })
      .where(eq(advisorRun.id, advisorId)),
  ]);
  return runId;
};

/** A column added to a run, which runs again until the column ends. */
export const addColumn = async (
  db: Database,
  runId: string,
  config: ColumnConfig
): Promise<string> => {
  const id = newId("pgc");
  const [row] = await db
    .select({ n: count() })
    .from(playgroundColumn)
    .where(eq(playgroundColumn.runId, runId));
  await db.batch([
    db.insert(playgroundColumn).values({
      id,
      runId,
      position: row?.n ?? 0,
      label: config.label,
      config,
    }),
    db
      .update(playgroundRun)
      .set({ status: "running", endedAt: null })
      .where(eq(playgroundRun.id, runId)),
  ]);
  return id;
};

/**
 * A round's column: the base column's models, the version's parts for the tuned agent, and only the
 * agents the tuned one needs. When the base column's filing was kept, an editor starts from it
 * rather than from a new reading, so a difference between rounds is the prompt's, not the reader's.
 */
export const roundConfig = (
  base: ColumnConfig,
  agent: PlaygroundAgent,
  parts: Record<string, string>,
  label: string,
  fromFiling: boolean
): ColumnConfig =>
  columnConfigSchema.parse({
    ...base,
    label,
    reader: {
      ...base.reader,
      run: agent === "reader" || (base.reader.run && !fromFiling),
      ...(agent === "reader" ? { prompts: parts } : {}),
    },
    storyEditor: {
      ...base.storyEditor,
      run: agent === "storyEditor",
      ...(agent === "storyEditor" ? { prompts: parts } : {}),
    },
    entityEditor: {
      ...base.entityEditor,
      run: agent === "entityEditor",
      ...(agent === "entityEditor" ? { prompts: parts } : {}),
    },
  });

export const updateAdvisor = (
  db: Database,
  id: string,
  patch: Partial<{
    status: "running" | "done" | "failed";
    outcome: string;
    rounds: AdvisorRound[];
    bestVersionId: string | null;
    bestColumnId: string | null;
    costUsd: number;
    endedAt: Date;
  }>
) => db.update(advisorRun).set(patch).where(eq(advisorRun.id, id));

export const requestAdvisorStop = (db: Database, id: string) =>
  db
    .update(advisorRun)
    .set({ stopRequested: true })
    .where(eq(advisorRun.id, id));

/**
 * The advisor's run closed with the advisor: its columns end it as they finish, but a run whose
 * advisor proposed no column, or stopped one, has no column left to end it.
 */
export const closeAdvisorRun = async (db: Database, runId: string) => {
  const columns = await db
    .select({ status: playgroundColumn.status, cost: playgroundColumn.costUsd })
    .from(playgroundColumn)
    .where(eq(playgroundColumn.runId, runId));
  if (columns.some((c) => c.status === "waiting" || c.status === "running")) {
    return;
  }
  const failed =
    columns.length > 0 && columns.every((c) => c.status === "failed");
  await db
    .update(playgroundRun)
    .set({
      status: failed ? "failed" : "done",
      costUsd: columns.reduce((sum, c) => sum + c.cost, 0),
      endedAt: new Date(),
    })
    .where(eq(playgroundRun.id, runId));
};
