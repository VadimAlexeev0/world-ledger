import type { Database } from "@world-ledger/db";
import {
  change,
  edition,
  entity,
  entityAlias,
  marker,
  relation,
  relationClaim,
} from "@world-ledger/db/schema/ledger";
import type {
  RelationStance,
  TrustLabel,
} from "@world-ledger/domain/vocabulary";
import { and, eq, sql } from "drizzle-orm";

import { liveIds } from "../live";
import { inList, insertRows, runBatch } from "../statements";
import type { Statement } from "../statements";
import { isLive, loadEntity } from "./dossier";
import { planProfile } from "./plan";
import type { MergePlan, ProfilePlan } from "./plan";
import type {
  ProfileOutcome,
  ProfileReceipt,
  ProfileView,
  ProfileWrite,
  RelationState,
} from "./types";

// The runner: an entity editor's write becomes one D1 batch, which is one transaction, ending in its
// change row. Writing the same entity and revision again returns the first receipt and writes
// nothing (architecture.md §8).

export const profileKey = (entityId: string, revision: number): string =>
  `profile:${entityId}:${revision}`;

interface RelationRow {
  id: string;
  subjectId: string;
  type: string;
  objectId: string;
  validFrom: string | null;
  validTo: string | null;
  label: TrustLabel | null;
  mergedInto: string | null;
  visibility: string;
  backing: string;
}

export const relationsAround = async (
  db: Database,
  ids: string[]
): Promise<Map<string, RelationState>> => {
  const rows = await db.all<RelationRow>(sql`
    select r.id, r.subject_id as subjectId, r.type, r.object_id as objectId,
      r.valid_from as validFrom, r.valid_to as validTo, r.label,
      r.merged_into as mergedInto, r.visibility,
      (select json_group_array(json_array(rc.claim_id, rc.stance))
        from relation_claim rc join claim c on c.id = rc.claim_id
        where rc.relation_id = r.id and c.visibility != 'deleted') as backing
    from relation r
    where r.subject_id in ${inList(ids)} or r.object_id in ${inList(ids)}`);
  return new Map(
    rows.map((r) => [
      r.id,
      {
        ...r,
        backing: new Map(JSON.parse(r.backing) as [string, RelationStance][]),
      },
    ])
  );
};

const namedClaims = (write: ProfileWrite): string[] => [
  ...write.upkeep.relations.flatMap((u) => [
    ...u.add.map((b) => b.claim),
    ...u.drop,
  ]),
  ...write.upkeep.newRelations.flatMap((n) => n.backing.map((b) => b.claim)),
  ...(write.edition?.profile ?? []).flatMap((s) =>
    s.cites.filter((c) => c.startsWith("cl_"))
  ),
];

const namedEntities = (write: ProfileWrite): string[] => [
  ...write.upkeep.newRelations.flatMap((n) => [n.subject, n.object]),
  ...write.upkeep.duplicates.map((d) => d.entity),
];

const labelsOf = async (
  db: Database,
  ids: string[]
): Promise<Map<string, TrustLabel | null>> => {
  if (ids.length === 0) {
    return new Map();
  }
  const rows = await db.all<{ id: string; label: TrustLabel | null }>(
    sql`select id, label from claim where id in ${inList(ids)}`
  );
  return new Map(rows.map((r) => [r.id, r.label]));
};

const openDuplicatesOf = async (
  db: Database,
  id: string
): Promise<Set<string>> => {
  const rows = await db.all<{ other: string | null }>(sql`
    select case when subject_id = ${id} then json_extract(evidence, '$.other') else subject_id end as other
    from marker
    where kind = 'duplicate_suspected' and status = 'open' and subject_kind = 'entity'
      and (subject_id = ${id} or json_extract(evidence, '$.other') = ${id})`);
  return new Set(rows.flatMap((r) => (r.other ? [r.other] : [])));
};

/** The ledger as the write finds it: the entity, its relations, and every record the write names. */
export const loadProfileView = async (
  db: Database,
  write: ProfileWrite
): Promise<ProfileView> => {
  const id = write.entityId;
  const row = await loadEntity(db, id);
  const live = isLive(row) ? row : null;
  const [holder] =
    write.upkeep.qid && live && !live.qid
      ? await db.all<{ id: string }>(sql`
          select id from entity where qid = ${write.upkeep.qid} and id != ${id}
            and merged_into is null and visibility != 'deleted'`)
      : [];
  const [aliases, relations, liveClaims, liveEntities, open, taken, owned] =
    await Promise.all([
      db.all<{ key: string }>(
        sql`select alias_key as key from entity_alias where entity_id = ${id}`
      ),
      relationsAround(db, holder ? [id, holder.id] : [id]),
      liveIds(db, "claim", [...new Set(namedClaims(write))]),
      liveIds(db, "entity", [...new Set(namedEntities(write))]),
      openDuplicatesOf(db, id),
      db.get<{ revision: number }>(sql`
        select coalesce(max(revision), 0) as revision from edition
        where subject_kind = 'entity' and subject_id = ${id}`),
      db.get<{ id: string }>(sql`
        select c.id from correction c
        where c.subject_kind = 'entity' and c.subject_id = ${id}
          and c.action = 'audit_edit' and c.status = 'applied'
          and json_extract(c.payload, '$.fix') = 'describe'
          and not exists (select 1 from correction u where u.action = 'undo'
            and json_extract(u.payload, '$.undoes') = c.id)
        limit 1`),
    ]);
  const backing = [...relations.values()].flatMap((r) => [...r.backing.keys()]);
  const added = [...liveClaims.values()].filter((c): c is string => c !== null);
  return {
    entity: live
      ? {
          id: live.id,
          type: live.type,
          qid: live.qid,
          description: live.description,
          lineByOwner: owned !== undefined,
        }
      : null,
    qidHolder: holder?.id ?? null,
    aliasKeys: new Set(aliases.map((a) => a.key)),
    relations,
    liveClaims,
    liveEntities,
    claimLabels: await labelsOf(db, [...new Set([...backing, ...added])]),
    openDuplicates: open,
    lastRevision: taken?.revision ?? 0,
  };
};

export const mergeStatements = (
  db: Database,
  merge: MergePlan,
  now: Date
): Statement[] => {
  const { from, into } = merge;
  const at = now.getTime();
  return [
    db.run(
      sql`update entity set merged_into = ${into}, updated_at = ${at} where id = ${from}`
    ),
    db.run(sql`
      insert or ignore into entity_alias (alias_key, entity_id, alias, language)
      select alias_key, ${into}, alias, language from entity_alias where entity_id = ${from}`),
    db.run(sql`
      insert or ignore into event_entity (event_id, entity_id, role)
      select event_id, ${into}, role from event_entity where entity_id = ${from}`),
    db.run(sql`delete from event_entity where entity_id = ${from}`),
    db.run(
      sql`update event set place_entity_id = ${into} where place_entity_id = ${from}`
    ),
    db.run(
      sql`update assertion set actor_entity_id = ${into} where actor_entity_id = ${from}`
    ),
    ...merge.repoint.map((r) =>
      db.run(sql`
        update relation set subject_id = ${r.subjectId}, object_id = ${r.objectId}, updated_at = ${at}
        where id = ${r.id}`)
    ),
    ...merge.fold.flatMap((f) => [
      db.run(sql`
        insert or ignore into relation_claim (relation_id, claim_id, stance)
        select ${f.into}, claim_id, stance from relation_claim where relation_id = ${f.id}`),
      db.run(
        sql`update relation set merged_into = ${f.into}, updated_at = ${at} where id = ${f.id}`
      ),
    ]),
    ...merge.drop.map((id) =>
      db.run(
        sql`update relation set visibility = 'deleted', updated_at = ${at} where id = ${id}`
      )
    ),
    db.run(
      sql`update search set id = ${into} where kind = 'entity' and id = ${from}`
    ),
  ];
};

/** Every write of a planned profile, in an order its foreign keys allow. */
export const profileStatements = (
  db: Database,
  write: ProfileWrite,
  plan: ProfilePlan,
  now: Date
): Statement[] => {
  const statements: Statement[] = [];
  if (plan.merge) {
    statements.push(...mergeStatements(db, plan.merge, now));
  }
  if (plan.entity) {
    statements.push(
      db
        .update(entity)
        .set(plan.entity)
        .where(eq(entity.id, write.entityId)) as Statement
    );
  }
  statements.push(
    ...insertRows(db, entityAlias, plan.aliases, { ignore: true }),
    ...plan.search.map((r) =>
      db.run(
        sql`insert into search (kind, id, text) values (${r.kind}, ${r.id}, ${r.text})`
      )
    ),
    ...insertRows(db, relation, plan.relations),
    ...plan.relationChanges.map(
      (c) =>
        db.update(relation).set(c.set).where(eq(relation.id, c.id)) as Statement
    ),
    ...plan.unbacking.map(
      (u) =>
        db
          .delete(relationClaim)
          .where(
            and(
              eq(relationClaim.relationId, u.relationId),
              eq(relationClaim.claimId, u.claimId)
            )
          ) as Statement
    ),
    ...plan.backing.map(
      (b) =>
        db
          .insert(relationClaim)
          .values(b)
          .onConflictDoUpdate({
            target: [relationClaim.relationId, relationClaim.claimId],
            set: { stance: b.stance },
          }) as Statement
    ),
    ...insertRows(db, marker, plan.markers),
    ...(plan.edition
      ? [db.insert(edition).values(plan.edition) as Statement]
      : []),
    db.insert(change).values({
      kind: "profile",
      actor: write.sessionId,
      key: profileKey(write.entityId, write.revision),
      touched: plan.touched,
      receipt: { ids: plan.ids, impact: {} },
    }) as Statement
  );
  return statements;
};

/** The receipt of a profile already written, if there is one. */
export const profileReceipt = async (
  db: Database,
  key: string
): Promise<ProfileReceipt | null> => {
  const [row] = await db
    .select({
      seq: change.seq,
      touched: change.touched,
      receipt: change.receipt,
    })
    .from(change)
    .where(eq(change.key, key))
    .limit(1);
  if (!row) {
    return null;
  }
  const ids = row.receipt?.ids ?? {};
  return {
    seq: row.seq,
    touched: row.touched,
    ids,
    mergedInto: ids.merged_into ?? null,
    replayed: true,
    notes: [],
  };
};

/**
 * Writes an entity editor's result: idempotent by entity and revision, checked against the ledger as
 * it is, and written as one batch. Called by the Ledger writer, and by local trials.
 */
export const applyProfile = async (
  db: Database,
  write: ProfileWrite,
  now: Date = new Date()
): Promise<ProfileOutcome> => {
  const key = profileKey(write.entityId, write.revision);
  const first = await profileReceipt(db, key);
  if (first) {
    return { receipt: first };
  }
  const planned = planProfile(
    write,
    await loadProfileView(db, write),
    undefined,
    now
  );
  if (!planned.ok) {
    return { invalid: planned.errors };
  }
  await runBatch(db, profileStatements(db, write, planned.plan, now));
  const written = await profileReceipt(db, key);
  if (!written) {
    throw new Error(`profile ${key} wrote no change row`);
  }
  return {
    receipt: { ...written, replayed: false, notes: planned.plan.notes },
  };
};
