import type { Database } from "@world-ledger/db";
import { sql } from "drizzle-orm";
import type { SQL } from "drizzle-orm";

import { filingKey } from "../filing/file";
import { runBatch } from "../statements";
import type { Statement } from "../statements";

// Rewinding a document's filing on a scratch ledger (LEARNING-PLAN.md §7), so its reader can read
// it again as if for the first time. A filing is one batch ending in its change row; the rows it
// created are among those it touched and were written at that row's moment. The rewind deletes
// the document's assertions, then each claim, event, relation, entity and story the filing
// created that nothing else has come to rest on since (an entity another filing named counts),
// their search rows, its feed lines and markers, and the change row itself, and sets the document
// back to fetched. Never on production.

// A batch is written in milliseconds; this much either side of its change row is the batch.
const BEFORE_MS = 5000;
const AFTER_MS = 1000;
// D1 binds at most 100 parameters to a statement, and some statements name a chunk twice.
const CHUNK = 45;

export interface RewindReport {
  rewound: boolean;
  assertions: number;
  claims: number;
  events: number;
  relations: number;
  entities: number;
  stories: number;
}

const NOTHING: RewindReport = {
  rewound: false,
  assertions: 0,
  claims: 0,
  events: 0,
  relations: 0,
  entities: 0,
  stories: 0,
};

const chunks = (ids: string[]) =>
  Array.from({ length: Math.ceil(ids.length / CHUNK) }, (_, i) =>
    ids.slice(i * CHUNK, (i + 1) * CHUNK)
  );

const list = (ids: string[]) =>
  sql`(${sql.join(
    ids.map((id) => sql`${id}`),
    sql`, `
  )})`;

/** The IDs among `ids` that a query, given each chunk as an `in` list, keeps. */
const keep = async (
  db: Database,
  ids: string[],
  query: (inList: SQL) => SQL
): Promise<string[]> => {
  const kept: string[] = [];
  for (const part of chunks(ids)) {
    // oxlint-disable-next-line no-await-in-loop -- a filing's IDs, a chunk or two
    const rows = await db.all<{ id: string }>(query(list(part)));
    kept.push(...rows.map((r) => r.id));
  }
  return kept;
};

const deleting = (
  db: Database,
  ids: string[],
  statement: (inList: SQL) => SQL
): Statement[] =>
  chunks(ids).map((part) => db.run(statement(list(part))) as Statement);

interface Filed {
  actor: string;
  at: number;
  ids: Partial<Record<string, string[]>>;
}

const filedOf = async (
  db: Database,
  documentId: string
): Promise<Filed | null> => {
  const [row] = await db.all<{
    actor: string;
    at: number;
    touched: string;
    receipt: string | null;
  }>(sql`select actor, created_at as at, touched, receipt from change
    where key = ${filingKey(documentId)}`);
  if (!row) {
    return null;
  }
  const touched = JSON.parse(row.touched) as Partial<Record<string, string[]>>;
  const receipt = row.receipt
    ? (JSON.parse(row.receipt) as { ids?: Record<string, string> })
    : {};
  // The receipt's IDs by their prefix, beside what the filing touched.
  const byKind: Partial<Record<string, string[]>> = { ...touched };
  const PREFIX: Record<string, string> = {
    cl: "claim",
    ev: "event",
    ent: "entity",
    rel: "relation",
    st: "story",
  };
  for (const id of Object.values(receipt.ids ?? {})) {
    const kind = PREFIX[id.split("_")[0] ?? ""];
    if (kind) {
      byKind[kind] = [...new Set([...(byKind[kind] ?? []), id])];
    }
  }
  return { actor: row.actor, at: row.at, ids: byKind };
};

/** Undoes a document's filing on a scratch ledger; nothing when it was never filed there. */
export const rewindFiling = async (
  db: Database,
  documentId: string
): Promise<RewindReport> => {
  const filed = await filedOf(db, documentId);
  if (!filed) {
    return NOTHING;
  }
  const lo = filed.at - BEFORE_MS;
  const hi = filed.at + AFTER_MS;
  const made = (kind: string) => filed.ids[kind] ?? [];

  const [{ n: assertions } = { n: 0 }] = await db.all<{ n: number }>(
    sql`select count(*) as n from assertion where document_id = ${documentId}`
  );
  await db.run(sql`delete from assertion where document_id = ${documentId}`);

  // What the filing created and nothing else rests on, in the order their references allow.
  const claims = await keep(
    db,
    made("claim"),
    (ids) => sql`select id from claim where id in ${ids}
      and created_at between ${lo} and ${hi}
      and not exists (select 1 from assertion a where a.claim_id = claim.id)`
  );
  await runBatch(db, [
    ...deleting(
      db,
      claims,
      (ids) =>
        sql`delete from claim_relation where claim_id in ${ids} or other_claim_id in ${ids}`
    ),
    ...deleting(
      db,
      claims,
      (ids) => sql`delete from relation_claim where claim_id in ${ids}`
    ),
    ...deleting(
      db,
      claims,
      (ids) => sql`delete from assessment where claim_id in ${ids}`
    ),
    ...deleting(db, claims, (ids) => sql`delete from claim where id in ${ids}`),
  ]);

  const events = await keep(
    db,
    made("event"),
    (ids) => sql`select id from event where id in ${ids}
      and created_at between ${lo} and ${hi}
      and not exists (select 1 from claim c where c.event_id = event.id)`
  );
  const relations = await keep(
    db,
    made("relation"),
    (ids) => sql`select id from relation where id in ${ids}
      and created_at between ${lo} and ${hi}
      and not exists (select 1 from relation_claim rc where rc.relation_id = relation.id)`
  );
  await runBatch(db, [
    ...deleting(
      db,
      events,
      (ids) => sql`delete from event_entity where event_id in ${ids}`
    ),
    ...deleting(
      db,
      events,
      (ids) =>
        sql`delete from event_link where from_event_id in ${ids} or to_event_id in ${ids}`
    ),
    ...deleting(
      db,
      events,
      (ids) => sql`delete from feed_entry where event_id in ${ids}`
    ),
    ...deleting(db, events, (ids) => sql`delete from event where id in ${ids}`),
    ...deleting(
      db,
      relations,
      (ids) => sql`delete from relation where id in ${ids}`
    ),
  ]);

  const entities = await keep(
    db,
    made("entity"),
    (ids) => sql`select id from entity where id in ${ids}
      and created_at between ${lo} and ${hi}
      and not exists (select 1 from assertion a where a.actor_entity_id = entity.id)
      and not exists (select 1 from event_entity ee where ee.entity_id = entity.id)
      and not exists (select 1 from event ev where ev.place_entity_id = entity.id)
      and not exists (select 1 from relation r
        where r.subject_id = entity.id or r.object_id = entity.id)
      and not exists (select 1 from change ch where ch.key != ${filingKey(documentId)}
        and ch.receipt like '%"' || entity.id || '"%')`
  );
  const stories = await keep(
    db,
    made("story"),
    (ids) => sql`select id from story where id in ${ids}
      and created_at between ${lo} and ${hi}
      and not exists (select 1 from event e where e.story_id = story.id)`
  );
  const gone = [...claims, ...events, ...relations, ...entities, ...stories];
  await runBatch(db, [
    ...deleting(
      db,
      entities,
      (ids) => sql`delete from entity_alias where entity_id in ${ids}`
    ),
    ...deleting(
      db,
      entities,
      (ids) =>
        sql`delete from edition where subject_kind = 'entity' and subject_id in ${ids}`
    ),
    ...deleting(
      db,
      entities,
      (ids) => sql`delete from entity where id in ${ids}`
    ),
    ...deleting(
      db,
      stories,
      (ids) => sql`delete from story_topic where story_id in ${ids}`
    ),
    ...deleting(
      db,
      stories,
      (ids) =>
        sql`delete from story_link where from_story_id in ${ids} or to_story_id in ${ids}`
    ),
    ...deleting(
      db,
      stories,
      (ids) =>
        sql`delete from edition where subject_kind = 'story' and subject_id in ${ids}`
    ),
    ...deleting(
      db,
      stories,
      (ids) => sql`delete from feed_entry where story_id in ${ids}`
    ),
    ...deleting(
      db,
      stories,
      (ids) => sql`delete from story_card where story_id in ${ids}`
    ),
    ...deleting(
      db,
      stories,
      (ids) => sql`delete from story where id in ${ids}`
    ),
    ...deleting(db, gone, (ids) => sql`delete from search where id in ${ids}`),
    // The filing's own feed lines and markers: one writer, so its batch's are its own.
    db.run(
      sql`delete from feed_entry where session_id = ${filed.actor}`
    ) as Statement,
    db.run(
      sql`delete from marker where created_at between ${lo} and ${hi}`
    ) as Statement,
    db.run(sql`update document set status = 'fetched', processed_at = null,
      failure_reason = null where id = ${documentId}`) as Statement,
    db.run(
      sql`delete from change where key = ${filingKey(documentId)}`
    ) as Statement,
  ]);
  return {
    rewound: true,
    assertions,
    claims: claims.length,
    events: events.length,
    relations: relations.length,
    entities: entities.length,
    stories: stories.length,
  };
};
