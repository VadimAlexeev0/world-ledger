import { createDb } from "@world-ledger/db";
import { setting } from "@world-ledger/db/schema/app";
import { isLiveProcessing } from "@world-ledger/db/settings";
import { WorkflowEntrypoint } from "cloudflare:workers";
import type {
  WorkflowEvent,
  WorkflowStep,
  WorkflowStepConfig,
} from "cloudflare:workers";
import { eq } from "drizzle-orm";

import type { LedgerJobKind, LedgerJobParams } from "../rpc";
import {
  LEDGER_TABLES,
  emptyTable,
  readManifest,
  restorePart,
  saveTable,
  writeManifest,
} from "./snapshots";
import type { LedgerManifest } from "./snapshots";

// The owner's ledger actions (design.md §13.7), one Workflow run each: save the ledger under a
// name; start fresh, which saves first and then empties it; restore a saved ledger, which saves the
// current one first. Saving first means no action loses the ledger it replaces. Each table, and
// each part of a restore, is a step, so a run that stops picks up where it was.

/** What the console shows while a job runs and after it ends. */
export interface LedgerJobState {
  id: string;
  kind: LedgerJobKind;
  name: string;
  restoreId?: string;
  stage: "saving" | "emptying" | "restoring" | "done" | "failed";
  // Steps done of the steps known so far.
  done: number;
  total: number;
  startedAt: number;
  endedAt?: number;
  savedId?: string;
  error?: string;
}

const LEDGER_JOB = "ledger_job";

const QUICK: WorkflowStepConfig = {
  retries: { limit: 5, delay: "5 seconds", backoff: "exponential" },
  timeout: "2 minutes",
};
const TABLE: WorkflowStepConfig = {
  retries: { limit: 3, delay: "30 seconds", backoff: "exponential" },
  timeout: "15 minutes",
};

type Db = ReturnType<typeof createDb>;

export const readLedgerJob = async (db: Db): Promise<LedgerJobState | null> => {
  const [row] = await db
    .select({ value: setting.value })
    .from(setting)
    .where(eq(setting.key, LEDGER_JOB))
    .limit(1);
  return row ? (JSON.parse(row.value) as LedgerJobState) : null;
};

export const writeLedgerJob = async (db: Db, state: LedgerJobState) => {
  const value = JSON.stringify(state);
  const updatedAt = new Date();
  await db
    .insert(setting)
    .values({ key: LEDGER_JOB, value, updatedAt })
    .onConflictDoUpdate({ target: setting.key, set: { value, updatedAt } });
};

/** Whether a new job may start: none running, and processing off, so nothing writes meanwhile. */
export const ledgerJobRefusal = async (db: Db): Promise<string | null> => {
  const current = await readLedgerJob(db);
  if (
    current &&
    current.stage !== "done" &&
    current.stage !== "failed" &&
    // A job silent for a day died without saying so.
    Date.now() - current.startedAt < 86_400_000
  ) {
    return `A ledger ${current.kind} is still running`;
  }
  if (await isLiveProcessing(db)) {
    return "Turn processing off first, so nothing writes to the ledger while it changes";
  }
  return null;
};

export class LedgerJob extends WorkflowEntrypoint<Env, LedgerJobParams> {
  async run(
    event: Readonly<WorkflowEvent<LedgerJobParams>>,
    step: WorkflowStep
  ): Promise<string> {
    const { jobId, kind, name, restoreId } = event.payload;
    const db = createDb(this.env);
    const d1 = this.env.DB;
    const bucket = this.env.DOCUMENTS;
    const state: LedgerJobState = {
      id: jobId,
      kind,
      name,
      ...(restoreId ? { restoreId } : {}),
      stage: "saving",
      done: 0,
      total: LEDGER_TABLES.length,
      startedAt: event.timestamp.getTime(),
    };
    // The state moves outside the steps, so a replayed run rebuilds it the same way; each report
    // is its own numbered step and writes the state as it was then.
    let reports = 0;
    const report = (change: Partial<LedgerJobState>) => {
      Object.assign(state, change);
      const snapshot = { ...state };
      reports += 1;
      return step.do(`report ${reports}`, QUICK, () =>
        writeLedgerJob(db, snapshot)
      );
    };
    try {
      const target = restoreId
        ? await step.do("read the saved ledger", QUICK, () =>
            readManifest(bucket, restoreId)
          )
        : null;
      if (restoreId && !target) {
        throw new Error(`No saved ledger ${restoreId}`);
      }
      const extra =
        kind === "save"
          ? 0
          : LEDGER_TABLES.length +
            Object.values(target?.tables ?? {}).reduce(
              (n, t) => n + t.parts,
              0
            );
      await report({ total: LEDGER_TABLES.length + extra });

      // Save the ledger as it stands.
      const savedId = `${jobId}`;
      const tables: LedgerManifest["tables"] = {};
      let bytes = 0;
      for (const table of LEDGER_TABLES) {
        // oxlint-disable-next-line no-await-in-loop -- one table at a time keeps D1 free for readers
        const saved = await step.do(`save ${table}`, TABLE, () =>
          saveTable(d1, bucket, savedId, table)
        );
        tables[table] = { rows: saved.rows, parts: saved.parts };
        bytes += saved.bytes;
        // oxlint-disable-next-line no-await-in-loop -- progress as it goes
        await report({ done: state.done + 1 });
      }
      await step.do("save manifest", QUICK, () =>
        writeManifest(bucket, {
          id: savedId,
          name,
          at: state.startedAt,
          tables,
          bytes,
        })
      );
      await report({ savedId });
      if (kind === "save") {
        await report({ stage: "done", endedAt: Date.now() });
        return savedId;
      }

      // Empty it, children first.
      await report({ stage: "emptying" });
      for (const table of LEDGER_TABLES.toReversed()) {
        // oxlint-disable-next-line no-await-in-loop -- children before parents, as the keys run
        await step.do(`empty ${table}`, TABLE, () => emptyTable(d1, table));
        // oxlint-disable-next-line no-await-in-loop -- progress as it goes
        await report({ done: state.done + 1 });
      }

      // Write the saved ledger back, parents first.
      if (target) {
        await report({ stage: "restoring" });
        for (const table of LEDGER_TABLES) {
          const parts = target.tables[table]?.parts ?? 0;
          for (let part = 0; part < parts; part += 1) {
            // oxlint-disable-next-line no-await-in-loop -- parents before children, as the keys run
            await step.do(`restore ${table} ${part}`, TABLE, () =>
              restorePart(d1, bucket, target.id, table, part)
            );
            // oxlint-disable-next-line no-await-in-loop -- progress as it goes
            await report({ done: state.done + 1 });
          }
        }
      }
      await report({ stage: "done", endedAt: Date.now() });
      return savedId;
    } catch (error) {
      await report({
        stage: "failed",
        endedAt: Date.now(),
        error: error instanceof Error ? error.message : String(error),
      });
      throw error;
    }
  }
}
