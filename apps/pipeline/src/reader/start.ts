import type { Database } from "@world-ledger/db";
import { document } from "@world-ledger/db/schema/ingest";
import { agentSession } from "@world-ledger/db/schema/ledger";
import { and, count, desc, eq, gte, lt, notInArray, or } from "drizzle-orm";

import { VERSION_HOLD_MS, versionedSources } from "../ingest/versions";
import { EUROPE } from "../placement";

// One ReadDocument Workflow per captured document, keyed by its ID, so starting one twice is a
// no-op (architecture.md §8). Capture starts each as it fetches; the cron sweep starts any it missed
// or that waited for the gate to open.

const BATCH_LIMIT = 100;
// Longer than capture takes to start a reader, so the sweep never races it.
const UNREAD_AFTER_MS = 10 * 60 * 1000;
// Enough for a day's waiting documents to start within a few sweeps of midnight, before the
// backlog's 24-hour expiry reaches them.
const SWEEP_LIMIT = 500;
// A paced stage reads one document at a time (owner, 24 Oct): a reader starts only once the last
// has finished, so the provider sees a steady trickle rather than bursts at each opening of the
// pace, and each pick is the newest at that moment.
const PACED_CONCURRENCY = 1;
// A reader still running after this long is taken to be stuck and no longer holds the next back.
const STUCK_READER_MS = 60 * 60 * 1000;

/** Reader sessions running now, leaving out any that have run long enough to be stuck. */
const runningReaders = async (db: Database, now: Date): Promise<number> => {
  const [row] = await db
    .select({ n: count() })
    .from(agentSession)
    .where(
      and(
        eq(agentSession.agent, "reader"),
        eq(agentSession.status, "running"),
        gte(agentSession.startedAt, new Date(now.getTime() - STUCK_READER_MS))
      )
    );
  return row?.n ?? 0;
};

/**
 * A reader's Workflow instance: the document's ID, so a second start is a no-op. A retry of a
 * document whose read failed takes a fresh suffix, since Workflows skip a used ID without an error
 * and the document would otherwise never be read again (8 Dec 2026).
 */
export const readerInstanceId = (
  documentId: string,
  retry: boolean,
  now: Date
): string =>
  retry ? `${documentId}-${now.getTime().toString(36)}` : documentId;

export const startReaders = async (
  env: Env,
  documentIds: string[],
  retried: ReadonlySet<string> = new Set(),
  now = new Date()
): Promise<void> => {
  for (let i = 0; i < documentIds.length; i += BATCH_LIMIT) {
    // oxlint-disable-next-line no-await-in-loop -- createBatch takes at most 100 instances; an ID already started is reported, not thrown
    await env.READ_DOCUMENT.createBatch({
      instances: documentIds.slice(i, i + BATCH_LIMIT).map((id) => ({
        id: readerInstanceId(id, retried.has(id), now),
        params: { documentId: id },
        locationHint: EUROPE.locationHint,
      })),
    });
  }
};

/**
 * Fetched documents no reader has taken up, oldest first. Only those captured since live processing
 * was turned on start by themselves. A paced stage reads one at a time, newest first: it reads
 * fewer than are captured, and the news is worth more fresh.
 */
export const findUnreadDocuments = async (
  db: Database,
  since: Date | null,
  {
    now = new Date(),
    paced = false,
    held = versionedSources(),
  }: { now?: Date; paced?: boolean; held?: readonly string[] } = {}
): Promise<string[]> => {
  const room = paced
    ? PACED_CONCURRENCY - (await runningReaders(db, now))
    : SWEEP_LIMIT;
  if (room <= 0) {
    return [];
  }
  const rows = await db
    .select({ id: document.id })
    .from(document)
    .where(
      and(
        eq(document.status, "fetched"),
        lt(document.fetchedAt, new Date(now.getTime() - UNREAD_AFTER_MS)),
        since ? gte(document.fetchedAt, since) : undefined,
        // A source that re-issues stories waits for the later version (sources.md §6).
        held.length > 0
          ? or(
              notInArray(document.sourceId, [...held]),
              lt(document.fetchedAt, new Date(now.getTime() - VERSION_HOLD_MS))
            )
          : undefined
      )
    )
    .orderBy(paced ? desc(document.fetchedAt) : document.fetchedAt)
    .limit(room);
  return rows.map((row) => row.id);
};
