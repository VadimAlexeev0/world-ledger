import { createDb } from "@world-ledger/db";
import type { Database } from "@world-ledger/db";
import { claim, story } from "@world-ledger/db/schema/ledger";
import { correct } from "@world-ledger/store/correct";
import { loadStoryView } from "@world-ledger/store/editing/view";
import { count, desc, isNull, sql } from "drizzle-orm";

import { EUROPE } from "../placement";
import { scratchD1 } from "./scratch-d1";
import { snapshotLedger } from "./snapshot";

// The scratch ledger's first test on production (PLAYGROUND-PLAN.md §6, step 1), run through the
// owner request: snapshot production's ledger, seed a scratch ledger from it, and check that the
// store reads the same from both, how fast, that full-text search works in a Durable Object, and
// that a write lands in the scratch ledger and not in production's. The scratch ledger is emptied
// at the end; the snapshot stays in R2 for the next run to reuse or compare.

const timed = async <T>(work: () => Promise<T>): Promise<[T, number]> => {
  const started = Date.now();
  const value = await work();
  return [value, Date.now() - started];
};

const claimCount = async (db: Database) => {
  const [row] = await db.select({ n: count() }).from(claim);
  return row?.n ?? 0;
};

const hiddenClaims = async (db: Database) => {
  const [row] = await db
    .select({ n: count() })
    .from(claim)
    .where(sql`${claim.visibility} <> 'visible'`);
  return row?.n ?? 0;
};

const searchHits = async (db: Database, words: string) => {
  const rows = await db.all<{ id: string }>(
    sql`select id from search where search match ${words} limit 20`
  );
  return rows.length;
};

export const checkScratchLedger = async (env: Env) => {
  const id = `check-${Date.now().toString(36)}`;
  const prod = createDb(env);
  const [snapshot, snapshotMs] = await timed(() =>
    snapshotLedger(env.DB, env.DOCUMENTS, id)
  );
  const ledger = env.SCRATCH_LEDGER.getByName(id, EUROPE);
  try {
    const [seeded, seedMs] = await timed(() => ledger.seed(id));
    const scratch = createDb({ DB: scratchD1(ledger) });
    const mismatched = Object.entries(snapshot.tables).filter(
      ([table, n]) => seeded.tables[table] !== n
    );
    const [newest] = await prod
      .select({ id: story.id })
      .from(story)
      .where(isNull(story.mergedInto))
      .orderBy(desc(story.updatedAt))
      .limit(1);
    const storyId = newest?.id ?? "";
    // One clock for both views: each carries when it was loaded.
    const at = Date.now();
    const [prodView, prodViewMs] = await timed(() =>
      loadStoryView(prod, storyId, at)
    );
    const [scratchView, scratchViewMs] = await timed(() =>
      loadStoryView(scratch, storyId, at)
    );
    const [prodHits, scratchHits] = await Promise.all([
      searchHits(prod, "Iran"),
      searchHits(scratch, "Iran"),
    ]);
    // One write, to the scratch ledger only: hide its first claim, then compare both ledgers.
    const [first] = await scratch.select({ id: claim.id }).from(claim).limit(1);
    const prodHiddenBefore = await hiddenClaims(prod);
    const [written, writeMs] = await timed(() =>
      correct(scratch, {
        key: `${id}-hide`,
        author: "playground-check",
        subject: { kind: "claim", id: first?.id ?? "" },
        action: "hide",
        reason: "scratch ledger check",
      })
    );
    return {
      id,
      snapshot: { ...snapshot, ms: snapshotMs },
      seed: { ...seeded, ms: seedMs, mismatched },
      storyView: {
        storyId,
        same: JSON.stringify(prodView) === JSON.stringify(scratchView),
        prodMs: prodViewMs,
        scratchMs: scratchViewMs,
      },
      search: { prodHits, scratchHits },
      write: {
        ok: "receipt" in written,
        ms: writeMs,
        scratchHidden: await hiddenClaims(scratch),
        prodHiddenBefore,
        prodHiddenAfter: await hiddenClaims(prod),
        claims: {
          prod: await claimCount(prod),
          scratch: await claimCount(scratch),
        },
      },
    };
  } finally {
    await ledger.wipe();
  }
};
