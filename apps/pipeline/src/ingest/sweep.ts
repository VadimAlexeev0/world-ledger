import type { Database } from "@world-ledger/db";
import { EXPIRED_REASON } from "@world-ledger/db/reasons";
import { document } from "@world-ledger/db/schema/ingest";
import { and, eq, gte, lt } from "drizzle-orm";

import { MAX_FETCH_ATTEMPTS } from "./fetch-queue";

// Longer than the queue's full retry schedule, so in-flight messages are never duplicated.
const STRANDED_AFTER_MS = 30 * 60 * 1000;
const SWEEP_LIMIT = 500;

/** Finds documents whose fetch message was lost, so they can be enqueued again. */
export const findStrandedDocuments = async (
  db: Database
): Promise<string[]> => {
  const rows = await db
    .select({ id: document.id })
    .from(document)
    .where(
      and(
        eq(document.status, "discovered"),
        lt(document.updatedAt, new Date(Date.now() - STRANDED_AFTER_MS)),
        lt(document.fetchAttempts, MAX_FETCH_ATTEMPTS)
      )
    )
    .limit(SWEEP_LIMIT);
  return rows.map((row) => row.id);
};

const HOUR_MS = 60 * 60 * 1000;
// Far beyond a workflow's full retry schedule plus integration retries.
const PROCESSING_TIMEOUT_MS = 12 * HOUR_MS;
// Older unprocessed news is not worth the spend once the pipeline catches up.
const BACKLOG_AFTER_MS = 24 * HOUR_MS;
const SETTLE_LIMIT = 100;

/** Links whose fetch attempts ran out end `scrape_failed` (§6.8): capture, in the core. */
export const settleStuckCapture = async (db: Database) => {
  await db
    .update(document)
    .set({ status: "scrape_failed", failureReason: "retries_exhausted" })
    .where(
      and(
        eq(document.status, "discovered"),
        gte(document.fetchAttempts, MAX_FETCH_ATTEMPTS),
        lt(document.updatedAt, new Date(Date.now() - STRANDED_AFTER_MS))
      )
    );
};

/**
 * Gives every captured document a terminal status eventually (§6.8): nothing waits forever.
 * Each version settles its own processing. The backlog expires only when the caller says so: while
 * processing is possible, so documents captured before a model key exists stay available as a
 * sample, and not on a stage that keeps what it did not read for a later batch.
 */
export const settleStuckProcessing = async (
  db: Database,
  { expireBacklog }: { expireBacklog: boolean }
): Promise<string[]> => {
  const now = Date.now();
  const timedOut = await db
    .update(document)
    .set({ status: "failed", failureReason: "processing_timeout" })
    .where(
      and(
        eq(document.status, "processing"),
        lt(document.updatedAt, new Date(now - PROCESSING_TIMEOUT_MS))
      )
    )
    .returning({ id: document.id });
  if (expireBacklog) {
    await db
      .update(document)
      .set({ status: "skipped", failureReason: EXPIRED_REASON })
      .where(
        and(
          eq(document.status, "fetched"),
          lt(document.discoveredAt, new Date(now - BACKLOG_AFTER_MS))
        )
      );
  }
  return timedOut.slice(0, SETTLE_LIMIT).map((row) => row.id);
};
