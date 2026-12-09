import type { Database } from "@world-ledger/db";
import { relationTriple } from "@world-ledger/domain/contracts/check-upkeep";
import { identityKey, nameKey } from "@world-ledger/domain/keys";
import type { EntityType } from "@world-ledger/domain/vocabulary";
import { sql } from "drizzle-orm";

import { liveIds, mergeableKinds } from "../live";
import type { MergeableKind } from "../live";
import { inList } from "../statements";
import { filedName } from "./types";
import type { Filing } from "./types";

// What the planner needs to know about the ledger as it is now: where every reference points after
// merges, which entities a new one may already be, the events and stories behind the decisions,
// and the relations that already join the document's entities.

export interface KnownEntity {
  id: string;
  type: EntityType;
  qid: string | null;
  // The plain keys (`nameKey`) of the names it was found by, when found by a name key.
  names?: string[];
}

export interface LedgerView {
  // Every ledger ID the filing names, followed through merges: the live ID, or null when gone.
  live: ReadonlyMap<string, string | null>;
  // Live entities by Wikidata ID.
  byQid: ReadonlyMap<string, KnownEntity>;
  // Live entities by identity key of a name or alias, oldest first.
  byKey: ReadonlyMap<string, KnownEntity[]>;
  // The live story of each live event an occurrence attaches to.
  storyOfEvent: ReadonlyMap<string, string>;
  // The live event of each live claim a claim is the same as.
  eventOfClaim: ReadonlyMap<string, string>;
  // Live relations among the entities the filing may resolve to, by "subject type object".
  relations: ReadonlyMap<string, string>;
  // The names and aliases of the live entities the filing refers to by ID.
  names: ReadonlyMap<string, string[]>;
  // The live organisation named as the document's source, and the identity key of that name: an
  // assertion in the outlet's own voice is its (architecture.md §4, owner 9 Dec 2026).
  outlet: { id: string; key: string } | null;
}

// A two-way tie is one relation whichever way a filing states it: Ansar Allah at war with the
// Saudi-led coalition is the coalition at war with Ansar Allah (9 Dec, one war drawn twice).
export const relationKey = relationTriple;

/** The ledger IDs a filing names, by kind. */
const referenced = ({
  result: { read, file },
}: Filing): Record<MergeableKind, string[]> => ({
  entity: [
    ...read.entities.flatMap((e) => (e.ref ? [e.ref] : [])),
    ...file.entities.flatMap((d) => (d.decision === "existing" ? [d.ref] : [])),
  ],
  event: file.occurrences.flatMap((d) =>
    d.decision === "attach" ? [d.event] : []
  ),
  story: file.occurrences.flatMap((d) =>
    d.decision === "new_event" ? [d.story] : []
  ),
  claim: file.claims.flatMap((d) =>
    d.decision === "same_as" ? [d.claim] : d.rivals.map((r) => r.claim)
  ),
  relation: file.relations.flatMap((d) =>
    d.decision === "existing" ? [d.relation] : []
  ),
});

const followAll = async (
  db: Database,
  ids: Record<MergeableKind, string[]>
): Promise<Map<string, string | null>> => {
  const found = await Promise.all(
    mergeableKinds.map((kind) => liveIds(db, kind, [...new Set(ids[kind])]))
  );
  return new Map(found.flatMap((map) => [...map]));
};

interface KeyRow extends KnownEntity {
  key: string;
  name: string;
}

const knownEntities = async (
  db: Database,
  ids: string[]
): Promise<Map<string, KnownEntity>> => {
  if (ids.length === 0) {
    return new Map();
  }
  const rows = await db.all<KnownEntity>(
    sql`select id, type, qid from entity where id in ${inList(ids)}`
  );
  return new Map(rows.map((row) => [row.id, row]));
};

const entitiesByQid = async (
  db: Database,
  qids: string[]
): Promise<Map<string, KnownEntity>> => {
  if (qids.length === 0) {
    return new Map();
  }
  const rows = await db.all<{ id: string; qid: string }>(
    sql`select id, qid from entity where qid in ${inList(qids)}`
  );
  // The entity holding a QID may since have been merged into another.
  const live = await liveIds(
    db,
    "entity",
    rows.map((r) => r.id)
  );
  const liveRows = await knownEntities(db, [
    ...new Set([...live.values()].filter((id) => id !== null)),
  ]);
  return new Map(
    rows.flatMap((row) => {
      const entity = liveRows.get(live.get(row.id) ?? "");
      return entity ? [[row.qid, entity] as const] : [];
    })
  );
};

const entitiesByKey = async (
  db: Database,
  keys: string[]
): Promise<Map<string, KnownEntity[]>> => {
  if (keys.length === 0) {
    return new Map();
  }
  const rows = await db.all<KeyRow>(sql`
    select k.key, k.name, e.id, e.type, e.qid
    from (
      select alias_key as key, alias as name, entity_id as id from entity_alias
      where alias_key in ${inList(keys)}
      union
      select name_key, name, id from entity where name_key in ${inList(keys)}
    ) k
    join entity e on e.id = k.id
    where e.merged_into is null and e.visibility != 'deleted'
    order by e.created_at, e.id`);
  const byKey = new Map<string, KnownEntity[]>();
  for (const { key, name, ...entity } of rows) {
    const list = byKey.get(key) ?? [];
    const known = list.find((e) => e.id === entity.id);
    if (known) {
      known.names = [...(known.names ?? []), nameKey(name)];
    } else {
      list.push({ ...entity, names: [nameKey(name)] });
    }
    byKey.set(key, list);
  }
  return byKey;
};

const parentsOf = async (
  db: Database,
  query: "event" | "claim",
  ids: string[]
): Promise<Map<string, string>> => {
  if (ids.length === 0) {
    return new Map();
  }
  const rows =
    query === "event"
      ? await db.all<{ id: string; parent: string }>(
          sql`select id, story_id as parent from event where id in ${inList(ids)}`
        )
      : await db.all<{ id: string; parent: string }>(
          sql`select id, event_id as parent from claim where id in ${inList(ids)}`
        );
  const live = await liveIds(db, query === "event" ? "story" : "event", [
    ...new Set(rows.map((r) => r.parent)),
  ]);
  return new Map(
    rows.flatMap((row) => {
      const parent = live.get(row.parent);
      return parent ? [[row.id, parent] as const] : [];
    })
  );
};

const relationsAmong = async (
  db: Database,
  ids: string[]
): Promise<Map<string, string>> => {
  if (ids.length < 2) {
    return new Map();
  }
  const rows = await db.all<{
    id: string;
    subject: string;
    type: string;
    object: string;
  }>(sql`
    select id, subject_id as subject, type, object_id as object from relation
    where subject_id in ${inList(ids)} and object_id in ${inList(ids)}
      and merged_into is null and visibility != 'deleted'`);
  return new Map(
    rows.map((r) => [relationKey(r.subject, r.type, r.object), r.id])
  );
};

const namesOf = async (
  db: Database,
  ids: string[]
): Promise<Map<string, string[]>> => {
  if (ids.length === 0) {
    return new Map();
  }
  const rows = await db.all<{ id: string; name: string }>(sql`
    select id, name from entity where id in ${inList(ids)}
    union all
    select entity_id, alias from entity_alias where entity_id in ${inList(ids)}`);
  const names = new Map<string, string[]>();
  for (const row of rows) {
    names.set(row.id, [...(names.get(row.id) ?? []), row.name]);
  }
  return names;
};

/** The ledger as it is, as far as this filing is concerned. */
export const loadView = async (
  db: Database,
  filing: Filing
): Promise<LedgerView> => {
  const { read, file } = filing.result;
  const newKeys = new Set(
    file.entities.filter((d) => d.decision === "new").map((d) => d.key)
  );
  const fresh = read.entities.filter((e) => !e.ref && newKeys.has(e.key));
  const qids = file.entities.flatMap((d) =>
    d.decision === "new" && d.qid ? [d.qid] : []
  );
  const live = await followAll(db, referenced(filing));
  const liveOf = (ids: string[]) =>
    [...new Set(ids.map((id) => live.get(id)))].filter(
      (id): id is string => typeof id === "string"
    );
  const source = await db.get<{ name: string }>(
    sql`select name from source where id = ${filing.doc.sourceId}`
  );
  const outletKey = source ? identityKey(source.name) : "";
  const [byQid, byKey, storyOfEvent, eventOfClaim, names, outlets] =
    await Promise.all([
      entitiesByQid(db, [...new Set(qids)]),
      entitiesByKey(db, [
        ...new Set(
          fresh.map((e) => identityKey(filedName(e.name))).filter(Boolean)
        ),
      ]),
      parentsOf(db, "event", liveOf(referenced(filing).event)),
      parentsOf(db, "claim", liveOf(referenced(filing).claim)),
      namesOf(db, liveOf(referenced(filing).entity)),
      entitiesByKey(db, outletKey ? [outletKey] : []),
    ]);
  const outlet = (outlets.get(outletKey) ?? []).find(
    (e) => e.type === "organization"
  );
  const entities = new Set([
    ...liveOf(referenced(filing).entity),
    ...[...byQid.values()].map((e) => e.id),
    ...[...byKey.values()].flat().map((e) => e.id),
  ]);
  return {
    live,
    byQid,
    byKey,
    storyOfEvent,
    eventOfClaim,
    relations: await relationsAmong(db, [...entities]),
    names,
    outlet: outlet ? { id: outlet.id, key: outletKey } : null,
  };
};
