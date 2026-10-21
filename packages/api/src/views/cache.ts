import type { Database } from "@world-ledger/db";
import { sql } from "drizzle-orm";
import { z } from "zod";

// Views cached by the versions of the records they read (AGENT-LOOP-PLAN.md §11.2). Every ledger
// write (filing, an edition, a profile, a correction, an audit) appends a row to `change` in the
// same batch, so the newest change's number versions every record at once: a view drawn at that
// number stays true until the next write, whichever records it read. One read of the clock replaces
// the dozen a view takes to draw.
//
// A view also depends on the time: home's window and ranking, what is still upcoming. So a drawn
// view lives five minutes at most, even with no write.
//
// Two levels: this isolate's memory, and the Cache API of the data centre, which a fresh isolate
// finds warm. Where there is no Cache API (Node, tests) only memory serves.

export const VIEW_TTL_MS = 5 * 60_000;
const MAX_ENTRIES = 500;
const ORIGIN = "https://views.world-ledger.internal/";

const entrySchema = z.object({ at: z.number(), value: z.unknown() });
type Entry = z.infer<typeof entrySchema>;

// The part of the Workers Cache API used here.
interface EdgeCache {
  match: (key: string) => Promise<Response | undefined>;
  put: (key: string, response: Response) => Promise<void>;
}

const memory = new Map<string, Entry>();

const clockRow = z.array(z.object({ seq: z.number().nullable() }));

/** The ledger's change clock: the newest change's number, 0 before the first. */
export const ledgerClock = async (db: Database): Promise<number> => {
  const [row] = clockRow.parse(
    await db.all(sql`select max(seq) as seq from change`)
  );
  return row?.seq ?? 0;
};

const edgeCache = (): EdgeCache | null =>
  (globalThis as { caches?: { default?: EdgeCache } }).caches?.default ?? null;

const remember = (key: string, entry: Entry): void => {
  memory.delete(key);
  memory.set(key, entry);
  // A Map iterates in insertion order, and a hit is reinserted: the first key is the least used.
  while (memory.size > MAX_ENTRIES) {
    const oldest = memory.keys().next();
    if (oldest.done) {
      break;
    }
    memory.delete(oldest.value);
  }
};

const fromEdge = async (key: string, now: number): Promise<Entry | null> => {
  const cache = edgeCache();
  const hit = await cache?.match(`${ORIGIN}${encodeURIComponent(key)}`);
  if (!hit) {
    return null;
  }
  const entry = entrySchema.parse(await hit.json());
  return now - entry.at < VIEW_TTL_MS ? entry : null;
};

const toEdge = async (key: string, entry: Entry): Promise<void> => {
  const cache = edgeCache();
  await cache?.put(
    `${ORIGIN}${encodeURIComponent(key)}`,
    Response.json(entry, {
      headers: { "cache-control": `max-age=${VIEW_TTL_MS / 1000}` },
    })
  );
};

/**
 * A view, drawn once per change of the ledger (and at most every five minutes) for every reader.
 * The key names the view and its input; the clock is added here.
 */
export const cachedView = async <T>(
  db: Database,
  key: string,
  draw: () => Promise<T>,
  now = Date.now()
): Promise<T> => {
  const full = `${await ledgerClock(db)}:${key}`;
  const held = memory.get(full);
  if (held && now - held.at < VIEW_TTL_MS) {
    remember(full, held);
    return held.value as T;
  }
  const edge = await fromEdge(full, now).catch((error: unknown) => {
    console.error("view cache read failed", error);
    return null;
  });
  if (edge) {
    remember(full, edge);
    return edge.value as T;
  }
  const entry = { at: now, value: await draw() };
  remember(full, entry);
  await toEdge(full, entry).catch((error: unknown) => {
    // The edge copy is a convenience: a failed put leaves the view served from memory.
    console.error("view cache put failed", error);
  });
  return entry.value as T;
};

/** Forgets every view this isolate holds; for tests. */
export const forgetViews = (): void => {
  memory.clear();
};
