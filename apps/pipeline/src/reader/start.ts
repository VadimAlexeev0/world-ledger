import type { Database } from "@world-ledger/db";
import { document } from "@world-ledger/db/schema/ingest";
import { and, eq, lt } from "drizzle-orm";

import { EUROPE } from "../placement";

// One ReadDocument Workflow per captured document, keyed by its ID, so starting one twice is a
// no-op (ARCHITECTURE.md §8). Capture starts each as it fetches; the cron sweep starts any it missed.

const BATCH_LIMIT = 100;
// Longer than capture takes to start a reader, so the sweep never races it.
const UNREAD_AFTER_MS = 10 * 60 * 1000;
const SWEEP_LIMIT = 100;

export const startReaders = async (
  env: Env,
  documentIds: string[]
): Promise<void> => {
  for (let i = 0; i < documentIds.length; i += BATCH_LIMIT) {
    // oxlint-disable-next-line no-await-in-loop -- createBatch takes at most 100 instances; an ID already started is reported, not thrown
    await env.READ_DOCUMENT.createBatch({
      instances: documentIds.slice(i, i + BATCH_LIMIT).map((id) => ({
        id,
        params: { documentId: id },
        locationHint: EUROPE.locationHint,
      })),
    });
  }
};

/** Fetched documents no reader has taken up, oldest first. */
export const findUnreadDocuments = async (db: Database): Promise<string[]> => {
  const rows = await db
    .select({ id: document.id })
    .from(document)
    .where(
      and(
        eq(document.status, "fetched"),
        lt(document.fetchedAt, new Date(Date.now() - UNREAD_AFTER_MS))
      )
    )
    .orderBy(document.fetchedAt)
    .limit(SWEEP_LIMIT);
  return rows.map((row) => row.id);
};
