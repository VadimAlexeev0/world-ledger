import type { Database } from "@world-ledger/db";
import { document } from "@world-ledger/db/schema/ingest";
import { and, eq, lt } from "drizzle-orm";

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
