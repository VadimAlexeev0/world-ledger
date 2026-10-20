import type { Database } from "@world-ledger/db";
import { document } from "@world-ledger/db/schema/ingest";
import { and, eq, gte, lt } from "drizzle-orm";

import { EUROPE } from "../placement";

// One ReadDocument Workflow per captured document, keyed by its ID, so starting one twice is a
// no-op (ARCHITECTURE.md §8). Capture starts each as it fetches; the cron sweep starts any it missed
// or that waited for the gate to open.

const BATCH_LIMIT = 100;
// Longer than capture takes to start a reader, so the sweep never races it.
const UNREAD_AFTER_MS = 10 * 60 * 1000;
// Enough for a day's waiting documents to start within a few sweeps of midnight, before the
// backlog's 24-hour expiry reaches them.
const SWEEP_LIMIT = 500;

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

/**
 * Fetched documents no reader has taken up, oldest first. Only those captured since live processing
 * was turned on start by themselves.
 */
export const findUnreadDocuments = async (
  db: Database,
  since: Date | null,
  now: Date = new Date()
): Promise<string[]> => {
  const rows = await db
    .select({ id: document.id })
    .from(document)
    .where(
      and(
        eq(document.status, "fetched"),
        lt(document.fetchedAt, new Date(now.getTime() - UNREAD_AFTER_MS)),
        since ? gte(document.fetchedAt, since) : undefined
      )
    )
    .orderBy(document.fetchedAt)
    .limit(SWEEP_LIMIT);
  return rows.map((row) => row.id);
};
