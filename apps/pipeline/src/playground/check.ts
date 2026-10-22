import { createDb } from "@world-ledger/db";
import type { Database } from "@world-ledger/db";
import { claim, story } from "@world-ledger/db/schema/ledger";
import { correct } from "@world-ledger/store/correct";
import { loadStoryView } from "@world-ledger/store/editing/view";
import { rewindFiling } from "@world-ledger/store/playground/rewind";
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

// The rewind's measure on production's data (LEARNING-PLAN.md §7): on a scratch copy, each
// document's filing rewound in turn, with the ledger's references checked whole after each and
// the rows outside the filing counted before and after. Every count a dangling reference finds
// should be zero; the rows outside should not move.
const DANGLING = {
  assertionClaim: sql`select count(*) as n from assertion a
    where not exists (select 1 from claim c where c.id = a.claim_id)`,
  claimEvent: sql`select count(*) as n from claim c
    where not exists (select 1 from event e where e.id = c.event_id)`,
  eventStory: sql`select count(*) as n from event e
    where not exists (select 1 from story s where s.id = e.story_id)`,
  participantEntity: sql`select count(*) as n from event_entity ee
    where not exists (select 1 from entity e where e.id = ee.entity_id)
      or not exists (select 1 from event v where v.id = ee.event_id)`,
  relationEnds: sql`select count(*) as n from relation r
    where not exists (select 1 from entity e where e.id = r.subject_id)
      or not exists (select 1 from entity e where e.id = r.object_id)`,
  relationClaims: sql`select count(*) as n from relation_claim rc
    where not exists (select 1 from claim c where c.id = rc.claim_id)
      or not exists (select 1 from relation r where r.id = rc.relation_id)`,
  claimRelations: sql`select count(*) as n from claim_relation cr
    where not exists (select 1 from claim c where c.id = cr.claim_id)
      or not exists (select 1 from claim c where c.id = cr.other_claim_id)`,
  speakers: sql`select count(*) as n from assertion a where a.actor_entity_id is not null
    and not exists (select 1 from entity e where e.id = a.actor_entity_id)`,
};

const countOf = async (db: Database, query: ReturnType<typeof sql>) => {
  const [row] = await db.all<{ n: number }>(query);
  return row?.n ?? 0;
};

const danglingOf = async (db: Database) => {
  const out: Record<string, number> = {};
  for (const [name, query] of Object.entries(DANGLING)) {
    // oxlint-disable-next-line no-await-in-loop -- a scratch copy, one check at a time
    out[name] = await countOf(db, query);
  }
  return out;
};

/** Assertions of other documents: the rows a rewind must never touch. */
const othersOf = (db: Database, documentId: string) =>
  countOf(
    db,
    sql`select count(*) as n from assertion where document_id != ${documentId}`
  );

export const checkRewind = async (env: Env, documentIds: readonly string[]) => {
  const id = `rewind-${Date.now().toString(36)}`;
  await snapshotLedger(env.DB, env.DOCUMENTS, id);
  const ledger = env.SCRATCH_LEDGER.getByName(id, EUROPE);
  try {
    await ledger.seed(id);
    const scratch = createDb({ DB: scratchD1(ledger) });
    const before = await danglingOf(scratch);
    const documents = [];
    for (const documentId of documentIds) {
      // oxlint-disable-next-line no-await-in-loop -- one rewind at a time, each measured
      const others = await othersOf(scratch, documentId);
      // oxlint-disable-next-line no-await-in-loop -- one rewind at a time, each measured
      const [report, ms] = await timed(() => rewindFiling(scratch, documentId));
      documents.push({
        documentId,
        report,
        ms,
        // oxlint-disable-next-line no-await-in-loop -- one rewind at a time, each measured
        othersMoved: (await othersOf(scratch, documentId)) - others,
        // oxlint-disable-next-line no-await-in-loop -- one rewind at a time, each measured
        dangling: await danglingOf(scratch),
      });
    }
    return { id, before, documents };
  } finally {
    await ledger.wipe();
  }
};
