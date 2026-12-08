import { createDb } from "@world-ledger/db";
import { sql } from "drizzle-orm";

import type { LedgerJobParams } from "../rpc";
import { ledgerJobRefusal, readLedgerJob, writeLedgerJob } from "./job";
import { ledgerCounts, listLedgers } from "./snapshots";

// The console's Ledger tab (design.md §13.7): what is saved, how big the current ledger is, and how
// the last action went.

const MAX_NAME = 120;

export const ledgersView = async (env: Env) => {
  const db = createDb(env);
  const [saved, job, current] = await Promise.all([
    listLedgers(env.DOCUMENTS),
    readLedgerJob(db),
    db.get<{
      stories: number;
      claims: number;
      entities: number;
      documents: number;
    }>(
      sql`select (select count(*) from story) as stories, (select count(*) from claim) as claims, (select count(*) from entity) as entities, (select count(*) from document) as documents`
    ),
  ]);
  return {
    current,
    job,
    saved: saved.map((m) => ({
      id: m.id,
      name: m.name,
      at: m.at,
      bytes: m.bytes,
      ...ledgerCounts(m.tables),
    })),
  };
};

/** Starts the owner's ledger action, or says why it cannot start now. */
export const startLedgerJob = async (
  env: Env,
  body: Omit<LedgerJobParams, "jobId">
): Promise<{ jobId: string } | { refused: string }> => {
  const db = createDb(env);
  const name = body.name.trim().slice(0, MAX_NAME);
  if (!name) {
    return { refused: "A saved ledger needs a name" };
  }
  if (body.kind === "restore" && !body.restoreId) {
    return { refused: "Say which saved ledger to restore" };
  }
  const refusal = await ledgerJobRefusal(db);
  if (refusal) {
    return { refused: refusal };
  }
  const jobId = `ledger-${new Date().toISOString().replaceAll(/[:.]/gu, "-")}`;
  // Written before the run starts, so a second click sees it running.
  await writeLedgerJob(db, {
    id: jobId,
    kind: body.kind,
    name,
    ...(body.restoreId ? { restoreId: body.restoreId } : {}),
    stage: "saving",
    done: 0,
    total: 0,
    startedAt: Date.now(),
  });
  await env.LEDGER_JOB.create({
    id: jobId,
    params: { jobId, kind: body.kind, name, restoreId: body.restoreId },
  });
  return { jobId };
};
