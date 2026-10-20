import type { Database } from "@world-ledger/db";
import { document } from "@world-ledger/db/schema/ingest";
import {
  assertion,
  change,
  claim,
  claimRelation,
  entity,
  entityAlias,
  event,
  eventEntity,
  feedEntry,
  marker,
  relation,
  relationClaim,
  story,
} from "@world-ledger/db/schema/ledger";
import { and, eq, isNull, sql } from "drizzle-orm";

import { inList, insertRows, runBatch } from "../statements";
import type { Statement } from "../statements";
import { freshness } from "./freshness";
import { planFiling } from "./plan";
import type { FilingPlan, SearchRow } from "./plan";
import type { FileOptions, FileOutcome, Filing, FilingReceipt } from "./types";
import { loadView } from "./view";

// The runner: a filing becomes one D1 batch, which is one transaction, ending in its change row.
// Filing the same document again returns the first receipt; a filing that overlaps events filed
// since its session read the ledger returns them instead of writing.

const SEARCH_COLUMNS = 3;
const MAX_PARAMS = 100;
const SEARCH_ROWS = Math.floor(MAX_PARAMS / SEARCH_COLUMNS);

export const filingKey = (documentId: string): string => `file:${documentId}`;

const searchStatements = (db: Database, rows: SearchRow[]): Statement[] => {
  const statements: Statement[] = [];
  for (let i = 0; i < rows.length; i += SEARCH_ROWS) {
    const values = rows
      .slice(i, i + SEARCH_ROWS)
      .map((r) => sql`(${r.kind}, ${r.id}, ${r.text})`);
    statements.push(
      db.run(
        sql`insert into search (kind, id, text) values ${sql.join(values, sql`, `)}`
      )
    );
  }
  return statements;
};

/** Every write of a planned filing, in an order its foreign keys allow. */
export const filingStatements = (
  db: Database,
  filing: Filing,
  plan: FilingPlan,
  now: Date
): Statement[] => {
  const { rows } = plan;
  return [
    ...insertRows(db, entity, rows.entities),
    ...plan.qids.map(
      ({ id, qid }) =>
        db
          .update(entity)
          .set({ qid })
          .where(and(eq(entity.id, id), isNull(entity.qid))) as Statement
    ),
    ...insertRows(db, entityAlias, rows.aliases, { ignore: true }),
    ...insertRows(db, story, rows.stories),
    ...insertRows(db, event, rows.events),
    ...insertRows(db, eventEntity, rows.participants, { ignore: true }),
    ...insertRows(db, claim, rows.claims),
    // A claim cited twice at the same place by one document keeps one assertion.
    ...insertRows(db, assertion, rows.assertions, { ignore: true }),
    ...insertRows(db, claimRelation, rows.claimRelations, { ignore: true }),
    ...insertRows(db, relation, rows.relations),
    ...insertRows(db, relationClaim, rows.relationClaims, { ignore: true }),
    ...insertRows(db, feedEntry, rows.feed),
    ...insertRows(db, marker, rows.markers),
    ...searchStatements(db, rows.search),
    ...(plan.material.length > 0
      ? [
          db
            .update(story)
            .set({ lastMaterialAt: now })
            .where(sql`${story.id} in ${inList(plan.material)}`) as Statement,
        ]
      : []),
    db
      .update(document)
      .set({ status: "processed", failureReason: null, processedAt: now })
      .where(eq(document.id, filing.doc.id)) as Statement,
    db.insert(change).values({
      kind: "file",
      actor: filing.sessionId,
      key: filingKey(filing.doc.id),
      touched: plan.touched,
      receipt: { ids: plan.ids, impact: plan.impact },
    }) as Statement,
  ];
};

/** The receipt of a filing already written, if there is one. */
export const filedReceipt = async (
  db: Database,
  documentId: string
): Promise<FilingReceipt | null> => {
  const [row] = await db
    .select({
      seq: change.seq,
      touched: change.touched,
      receipt: change.receipt,
    })
    .from(change)
    .where(eq(change.key, filingKey(documentId)))
    .limit(1);
  return row
    ? {
        seq: row.seq,
        ids: row.receipt?.ids ?? {},
        touched: row.touched,
        impact: row.receipt?.impact ?? {},
        replayed: true,
        notes: [],
      }
    : null;
};

/**
 * Files a reader's result: idempotent by document, checked for freshness, validated against the
 * ledger as it is, and written as one batch. Called by the Ledger writer, and by local trials.
 */
export const fileDocument = async (
  db: Database,
  filing: Filing,
  options: FileOptions = {}
): Promise<FileOutcome> => {
  const first = await filedReceipt(db, filing.doc.id);
  if (first) {
    return { receipt: first };
  }
  const planned = planFiling(filing, await loadView(db, filing));
  if (!planned.ok) {
    return { invalid: planned.errors, gone: planned.gone };
  }
  const { plan } = planned;
  const since = Math.max(filing.result.clock, options.acknowledgedClock ?? 0);
  const conflict = await freshness(db, plan.probes, since);
  if (conflict) {
    return { conflict };
  }
  await runBatch(
    db,
    filingStatements(db, filing, plan, options.now ?? new Date())
  );
  const written = await filedReceipt(db, filing.doc.id);
  if (!written) {
    throw new Error(`filing ${filing.doc.id} wrote no change row`);
  }
  return { receipt: { ...written, replayed: false, notes: plan.notes } };
};
