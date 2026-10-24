import type { Database } from "@world-ledger/db";
import { setting } from "@world-ledger/db/schema/app";
import { document, source } from "@world-ledger/db/schema/ingest";
import { and, asc, eq, gte, inArray, isNotNull } from "drizzle-orm";

// A stage that reads another stage's captured documents instead of capturing its own (owner,
// 24 Oct: the Command Code graph reads what production captures). Each cron copies the documents
// production fetched since the last copy, row and body, into this stage's ledger as fetched; this
// stage's own gate and readers take them from there. Production is only read.

// Under D1's 100 bound parameters, since the rows already here are looked up by ID.
const BATCH = 80;
const CURSOR_KEY = "mirror_cursor";
const HOUR_MS = 60 * 60 * 1000;
// The first copy reaches this far back, so the stage has documents to read at once.
const FIRST_LOOK_BACK_MS = 6 * HOUR_MS;

// What production captured for reading, whatever its readers have since made of it. A document
// capture skipped (a relayed copy) or failed (a paywall) stays out. So does one production's reader
// skipped before the copy saw it: with production's switch off its documents wait as fetched.
const READABLE = ["fetched", "processing", "processed", "failed"] as const;

export interface MirrorFrom {
  db: Database;
  bodies: R2Bucket;
}

const cursorOf = async (db: Database, now: Date): Promise<Date> => {
  const [row] = await db
    .select({ value: setting.value })
    .from(setting)
    .where(eq(setting.key, CURSOR_KEY));
  const at = Number(row?.value);
  return new Date(
    Number.isFinite(at) && at > 0 ? at : now.getTime() - FIRST_LOOK_BACK_MS
  );
};

/** Copies documents production fetched since the last copy; returns the IDs now waiting here. */
export const mirrorDocuments = async (
  db: Database,
  bodies: R2Bucket,
  from: MirrorFrom,
  now: Date = new Date()
): Promise<string[]> => {
  const since = await cursorOf(db, now);
  const rows = await from.db
    .select()
    .from(document)
    .where(
      and(
        gte(document.fetchedAt, since),
        inArray(document.status, [...READABLE]),
        isNotNull(document.bodyKey)
      )
    )
    .orderBy(asc(document.fetchedAt))
    .limit(BATCH);
  const last = rows.at(-1)?.fetchedAt;
  if (!last) {
    return [];
  }
  // Rows already here (the cursor's own instant is read again) and sources this code no longer
  // lists are passed over.
  const ids = rows.map((r) => r.id);
  const [here, known] = await Promise.all([
    db
      .select({ id: document.id })
      .from(document)
      .where(inArray(document.id, ids)),
    db.select({ id: source.id }).from(source),
  ]);
  const skip = new Set(here.map((r) => r.id));
  const sources = new Set(known.map((r) => r.id));
  const copied: string[] = [];
  for (const row of rows) {
    if (skip.has(row.id) || !sources.has(row.sourceId) || !row.bodyKey) {
      continue;
    }
    // oxlint-disable-next-line no-await-in-loop -- one body at a time keeps the cron's memory flat
    const body = await from.bodies.get(row.bodyKey);
    if (!body) {
      continue;
    }
    // The body lands before the row, so a reader never finds a document without one.
    // oxlint-disable-next-line no-await-in-loop -- as above
    await bodies.put(row.bodyKey, await body.text(), {
      httpMetadata: { contentType: "text/plain; charset=utf-8" },
    });
    // oxlint-disable-next-line no-await-in-loop -- as above
    await db
      .insert(document)
      .values({
        ...row,
        status: "fetched",
        failureReason: null,
        processedAt: null,
        updatedAt: now,
      })
      .onConflictDoNothing();
    copied.push(row.id);
  }
  await db
    .insert(setting)
    .values({ key: CURSOR_KEY, value: String(last.getTime()) })
    .onConflictDoUpdate({
      target: setting.key,
      set: { value: String(last.getTime()), updatedAt: now },
    });
  return copied;
};
