import { createDb } from "@world-ledger/db";
import {
  playgroundColumn,
  playgroundRun,
} from "@world-ledger/db/schema/playground";
import {
  failColumns,
  setRunSnapshot,
} from "@world-ledger/store/playground/records";
import type { PlaygroundSubject } from "@world-ledger/store/playground/records";
import { WorkflowEntrypoint } from "cloudflare:workers";
import type {
  WorkflowEvent,
  WorkflowStep,
  WorkflowStepConfig,
} from "cloudflare:workers";
import { asc, eq } from "drizzle-orm";

import type { PlaygroundRunParams } from "../rpc";
import { stoppedBy } from "../stopped";
import { snapshotLedger } from "./snapshot";

// A playground run (PLAYGROUND-PLAN.md §3): production's ledger snapshotted once, so every column
// starts from the same ledger, then a PlaygroundColumn Workflow for each column, all at once.

const QUICK: WorkflowStepConfig = {
  retries: { limit: 5, delay: "5 seconds", backoff: "exponential" },
  timeout: "2 minutes",
};
const SNAPSHOT: WorkflowStepConfig = {
  retries: { limit: 2, delay: "30 seconds", backoff: "exponential" },
  timeout: "10 minutes",
};

export class PlaygroundRun extends WorkflowEntrypoint<
  Env,
  PlaygroundRunParams
> {
  async run(
    event: Readonly<WorkflowEvent<PlaygroundRunParams>>,
    step: WorkflowStep
  ): Promise<string> {
    const { runId } = event.payload;
    const db = createDb(this.env);
    const columns = await step.do("columns", QUICK, async () => {
      const [run] = await db
        .select()
        .from(playgroundRun)
        .where(eq(playgroundRun.id, runId));
      const rows = await db
        .select({ id: playgroundColumn.id })
        .from(playgroundColumn)
        .where(eq(playgroundColumn.runId, runId))
        .orderBy(asc(playgroundColumn.position));
      return {
        subject: run
          ? ({ kind: run.subjectKind, id: run.subjectId } as PlaygroundSubject)
          : null,
        ids: rows.map((r) => r.id),
      };
    });
    const { subject } = columns;
    if (!subject) {
      return "no such run";
    }
    try {
      await step.do("snapshot", SNAPSHOT, async () => {
        const manifest = await snapshotLedger(
          this.env.DB,
          this.env.DOCUMENTS,
          runId
        );
        await setRunSnapshot(db, runId, runId);
        return manifest.tables;
      });
      await step.do("start columns", QUICK, async () => {
        await this.env.PLAYGROUND_COLUMN.createBatch(
          columns.ids.map((columnId) => ({
            id: columnId,
            params: { runId, columnId, snapshotId: runId, subject },
          }))
        );
        return columns.ids.length;
      });
      return `${columns.ids.length} columns started`;
    } catch (error) {
      const outcome = stoppedBy(error);
      await step.do("failed", QUICK, async () => {
        await failColumns(db, columns.ids, outcome);
        await db
          .update(playgroundRun)
          .set({ status: "failed", endedAt: new Date() })
          .where(eq(playgroundRun.id, runId));
        return outcome;
      });
      return outcome;
    }
  }
}
