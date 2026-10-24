import type { Database } from "@world-ledger/db";
import { document } from "@world-ledger/db/schema/ingest";
import { and, desc, eq, gte, lt } from "drizzle-orm";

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
// A paced stage starts this many a sweep, so one sweep cannot run far past its pace.
const PACED_SWEEP_LIMIT = 3;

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
 * was turned on start by themselves. A paced stage reads a few at a time, newest first: it reads
 * fewer than are captured, and the news is worth more fresh.
 */
export const findUnreadDocuments = async (
  db: Database,
  since: Date | null,
  { now = new Date(), paced = false }: { now?: Date; paced?: boolean } = {}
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
    .orderBy(paced ? desc(document.fetchedAt) : document.fetchedAt)
    .limit(paced ? PACED_SWEEP_LIMIT : SWEEP_LIMIT);
  return rows.map((row) => row.id);
};
