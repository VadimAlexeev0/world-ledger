import type {
  DossierEvent,
  DossierRelation,
  EntityDossier,
  EntityRef,
} from "@world-ledger/agents/entity-editor/ports";
import type { WikidataHit } from "@world-ledger/agents/reader/ports";
import { WITHDRAWN_CODES } from "@world-ledger/agents/wikidata/item";
import type {
  Wikidata,
  WikidataItems,
} from "@world-ledger/agents/wikidata/search";
import type { Database } from "@world-ledger/db";
import { entityEditionSchema } from "@world-ledger/domain/contracts/entity-editor";
import type { EditionSentence } from "@world-ledger/domain/contracts/entity-editor";
import type {
  EntityType,
  RelationStance,
  TimePrecision,
  TrustLabel,
} from "@world-ledger/domain/vocabulary";
import type { WikidataItem } from "@world-ledger/domain/wikidata";
import { sql } from "drizzle-orm";

import { ledgerClock } from "../clock";
import { inList } from "../statements";
import { formatTime } from "../text";
import {
  assertedBy,
  claimsOfEvents,
  loadClaimRows,
  nameWords,
  rankClaims,
  toDossierClaims,
} from "./claims";
import { duplicateCandidates } from "./duplicates";

// Everything the ledger holds about one entity, as the entity editor is shown it: its names and
// Wikidata, its relations with their backing, its events, the claims about it, the entities it can
// link to, possible duplicates and its current profile. Read once per session; the session keeps it.

const MAX_EVENTS = 20;
const MAX_NAMED = 60;
// A stored Wikidata item is read again after this long.
export const WIKIDATA_KEPT_MS = 30 * 86_400_000;

export interface EntityRow {
  id: string;
  name: string;
  type: EntityType;
  qid: string | null;
  description: string | null;
  wikidataDescription: string | null;
  wikidata: string | null;
  enrichedAt: number | null;
  mergedInto: string | null;
  visibility: string;
}

export const loadEntity = async (
  db: Database,
  id: string
): Promise<EntityRow | null> => {
  const [row] = await db.all<EntityRow>(sql`
    select id, name, type, qid, description, wikidata_description as wikidataDescription,
      wikidata, enriched_at as enrichedAt, merged_into as mergedInto, visibility
    from entity where id = ${id}`);
  return row ?? null;
};

export const isLive = (row: EntityRow | null): row is EntityRow =>
  row !== null && row.mergedInto === null && row.visibility !== "deleted";

const aliasesOf = async (db: Database, id: string): Promise<string[]> => {
  const rows = await db.all<{ alias: string }>(sql`
    select distinct alias from entity_alias where entity_id = ${id} order by alias`);
  return rows.map((r) => r.alias);
};

interface EventRow {
  id: string;
  headline: string;
  start: number;
  precision: TimePrecision;
  storyId: string;
  storyTitle: string;
  rank: number;
  claims: number;
}

const ROLES = ["actor", "target", "affected", "location", "mentioned"];

const eventsOf = async (
  db: Database,
  id: string
): Promise<{ events: DossierEvent[]; total: number }> => {
  const rows = await db.all<EventRow>(sql`
    select e.id, e.headline, e.time_start as start, e.time_precision as precision,
      e.story_id as storyId, s.title as storyTitle,
      min(case x.role when 'actor' then 0 when 'target' then 1 when 'affected' then 2
        when 'location' then 3 else 4 end) as rank,
      (select count(*) from claim c
        where c.event_id = e.id and c.merged_into is null and c.visibility != 'deleted') as claims
    from (
      select event_id, role from event_entity where entity_id = ${id}
      union all select id, 'location' from event where place_entity_id = ${id}
    ) x
    join event e on e.id = x.event_id
    join story s on s.id = e.story_id
    where e.merged_into is null and e.visibility != 'deleted'
    group by e.id
    order by e.time_start desc, e.id`);
  return {
    events: rows.slice(0, MAX_EVENTS).map((e) => ({
      id: e.id,
      headline: e.headline,
      time: formatTime(e.start, e.precision),
      storyId: e.storyId,
      storyTitle: e.storyTitle,
      role: ROLES[e.rank] ?? "mentioned",
      claims: e.claims,
    })),
    total: rows.length,
  };
};

interface RelationRow {
  id: string;
  subjectId: string;
  subjectName: string;
  type: string;
  objectId: string;
  objectName: string;
  validFrom: string | null;
  validTo: string | null;
  label: TrustLabel | null;
  proposed: string | null;
  backing: string;
}

/** An entity's live relations, with the claims that back or dispute each. */
export const relationsOf = async (
  db: Database,
  id: string
): Promise<DossierRelation[]> => {
  const rows = await db.all<RelationRow>(sql`
    select r.id, r.subject_id as subjectId, s.name as subjectName, r.type,
      r.object_id as objectId, o.name as objectName, r.valid_from as validFrom,
      r.valid_to as validTo, r.label, r.proposed_reason as proposed,
      (select json_group_array(json_object('claimId', rc.claim_id, 'stance', rc.stance))
        from relation_claim rc join claim c on c.id = rc.claim_id
        where rc.relation_id = r.id and c.visibility != 'deleted') as backing
    from relation r
    join entity s on s.id = r.subject_id
    join entity o on o.id = r.object_id
    where (r.subject_id = ${id} or r.object_id = ${id})
      and r.merged_into is null and r.visibility != 'deleted'
    order by r.created_at, r.id`);
  return rows.map((r) => ({
    id: r.id,
    subject: { id: r.subjectId, name: r.subjectName },
    type: r.type,
    object: { id: r.objectId, name: r.objectName },
    from: r.validFrom,
    to: r.validTo,
    label: r.label,
    proposed: r.proposed,
    backing: JSON.parse(r.backing) as {
      claimId: string;
      stance: RelationStance;
    }[],
  }));
};

/** Entities it can link to and relate to: its relations' other ends and its events' participants. */
const namedAround = async (
  db: Database,
  id: string,
  eventIds: string[],
  relations: DossierRelation[]
): Promise<EntityRef[]> => {
  const ends = relations.flatMap((r) => [r.subject.id, r.object.id]);
  const rows = await db.all<EntityRef>(sql`
    select x.id, x.name, x.type, x.qid, x.description from entity x
    where x.merged_into is null and x.visibility != 'deleted' and x.id != ${id}
      and (x.id in ${inList(ends)}
        or x.id in (select entity_id from event_entity where event_id in ${inList(eventIds)})
        or x.id in (select place_entity_id from event where id in ${inList(eventIds)}))
    order by x.name
    limit ${MAX_NAMED}`);
  return rows;
};

/** The current edition's profile, and its revision. */
export const currentProfile = async (
  db: Database,
  id: string
): Promise<{ profile: EditionSentence[] | null; revision: number }> => {
  const [row] = await db.all<{ revision: number; body: string }>(sql`
    select revision, body from edition
    where subject_kind = 'entity' and subject_id = ${id}
    order by revision desc limit 1`);
  if (!row) {
    return { profile: null, revision: 0 };
  }
  const parsed = entityEditionSchema.safeParse(JSON.parse(row.body));
  return {
    profile: parsed.success ? parsed.data.profile : null,
    revision: row.revision,
  };
};

/**
 * Whether the item held for an entity names a country that no longer exists. One read before
 * withdrawn codes were passed over names the USSR as a Russian official's country (findings.md
 * §10), and it is read again rather than kept for a month.
 */
export const namesWithdrawnCountry = (row: Pick<EntityRow, "wikidata">) => {
  if (!row.wikidata) {
    return false;
  }
  const { country } = JSON.parse(row.wikidata) as WikidataItem;
  return (
    country !== null && country !== undefined && WITHDRAWN_CODES.has(country)
  );
};

const storedItem = (row: EntityRow, now: number): WikidataItem | null => {
  if (
    !(row.wikidata && row.enrichedAt && now - row.enrichedAt < WIKIDATA_KEPT_MS)
  ) {
    return null;
  }
  return namesWithdrawnCountry(row)
    ? null
    : (JSON.parse(row.wikidata) as WikidataItem);
};

/** Its Wikidata item: as stored when fresh, else read again; the stored one if reading fails. */
export const itemFor = async (
  row: EntityRow,
  wikidata: WikidataItems,
  now = Date.now()
): Promise<WikidataItem | null> => {
  if (!row.qid) {
    return null;
  }
  const fresh = storedItem(row, now);
  if (fresh) {
    return fresh;
  }
  try {
    return await wikidata.item(row.qid);
  } catch {
    return row.wikidata ? (JSON.parse(row.wikidata) as WikidataItem) : null;
  }
};

/** Its Wikidata item read afresh, for an enrichment that needs no model; null without a QID. */
export const freshItem = async (
  db: Database,
  wikidata: WikidataItems,
  id: string
): Promise<WikidataItem | null> => {
  const row = await loadEntity(db, id);
  return isLive(row) && row.qid ? wikidata.item(row.qid) : null;
};

/** The next revision of an entity's edition, for a trial; the Ledger writer counts its own. */
export const nextRevision = async (
  db: Database,
  id: string
): Promise<number> => {
  const row = await db.get<{ revision: number }>(sql`
    select coalesce(max(revision), 0) + 1 as revision from edition
    where subject_kind = 'entity' and subject_id = ${id}`);
  return row?.revision ?? 1;
};

/** Wikidata items its name finds, when it has no QID; none when Wikidata cannot answer. */
const hitsFor = async (
  row: EntityRow,
  wikidata: Wikidata
): Promise<WikidataHit[]> => {
  if (row.qid) {
    return [];
  }
  try {
    return await wikidata.search(row.name);
  } catch {
    return [];
  }
};

export const loadDossier = async (
  db: Database,
  wikidata: Wikidata & WikidataItems,
  id: string
): Promise<EntityDossier | null> => {
  const row = await loadEntity(db, id);
  if (!isLive(row)) {
    return null;
  }
  const [clock, aliases, events, relations, asserted, eventClaims, current] =
    await Promise.all([
      ledgerClock(db),
      aliasesOf(db, id),
      eventsOf(db, id),
      relationsOf(db, id),
      assertedBy(db, id),
      claimsOfEvents(db, id),
      currentProfile(db, id),
    ]);
  const backing = new Set(
    relations.flatMap((r) => r.backing.map((b) => b.claimId))
  );
  const inEvents = new Set(eventClaims.map((c) => c.id));
  const outside = await loadClaimRows(
    db,
    [...asserted, ...backing].filter((c) => !inEvents.has(c))
  );
  const ranked = rankClaims([...eventClaims, ...outside], {
    asserted,
    backing,
    words: nameWords([row.name, ...aliases], row.type),
  });
  const [claims, named, duplicates, item, hits] = await Promise.all([
    toDossierClaims(db, ranked.claims, ranked.ties),
    namedAround(
      db,
      id,
      events.events.map((e) => e.id),
      relations
    ),
    duplicateCandidates(db, {
      id,
      type: row.type,
      names: [row.name, ...aliases],
    }),
    itemFor(row, wikidata),
    hitsFor(row, wikidata),
  ]);
  return {
    entity: {
      id: row.id,
      name: row.name,
      type: row.type,
      qid: row.qid,
      description: row.description,
      wikidataDescription: row.wikidataDescription ?? item?.description ?? null,
      aliases,
    },
    item,
    wikidataHits: hits,
    events: events.events,
    moreEvents: events.total - events.events.length,
    claims,
    moreClaims: ranked.more,
    relations,
    named,
    duplicates,
    profile: current.profile,
    revision: current.revision,
    clock,
  };
};
