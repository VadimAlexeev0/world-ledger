import type { ToolAnswer } from "@world-ledger/agents/reader/ports";
import type { Database } from "@world-ledger/db";
import type { Quantity } from "@world-ledger/db/schema/ledger";
import type { TimePrecision } from "@world-ledger/domain/vocabulary";
import { sql } from "drizzle-orm";

import { assertersOf } from "./events";
import { liveIds } from "./live";
import type { MergeableKind } from "./live";
import { eventLine, loadEventLines } from "./search";
import { formatTime } from "./text";

// The read_record tool: an event with all its claims and participants, a story with its recent
// events, or an entity with its aliases and recent events. A merged record is followed to the one
// it became, and the answer says so.

const RECENT = 20;

const KINDS: Record<string, MergeableKind> = {
  ev: "event",
  st: "story",
  ent: "entity",
};

interface EventRow {
  id: string;
  headline: string;
  type: string;
  start: number;
  precision: TimePrecision;
  place: string | null;
  impact: string;
  scheduled: number;
  background: number;
  storyId: string;
  storyTitle: string;
}

interface ParticipantRow {
  id: string;
  name: string;
  role: string;
}

interface ClaimRow {
  id: string;
  proposition: string;
  modality: string;
  label: string | null;
  central: number;
  start: number | null;
  precision: TimePrecision | null;
  quantity: string | null;
}

const amount = (raw: string | null): string | null => {
  if (!raw) {
    return null;
  }
  const q = JSON.parse(raw) as Quantity;
  return `${q.bound} ${q.value}${q.upper === null ? "" : `–${q.upper}`} ${q.measure}`;
};

const readEvent = async (db: Database, id: string): Promise<ToolAnswer> => {
  const [event] = await db.all<EventRow>(sql`
    select e.id, e.headline, e.type, e.time_start as start, e.time_precision as precision,
      e.place_label as place, e.impact, e.scheduled, e.background,
      e.story_id as storyId, s.title as storyTitle
    from event e join story s on s.id = e.story_id where e.id = ${id}`);
  if (!event) {
    return { text: `No event ${id}.`, ids: [] };
  }
  const [participants, claims] = await Promise.all([
    db.all<ParticipantRow>(sql`
      select x.id, x.name, ee.role from event_entity ee join entity x on x.id = ee.entity_id
      where ee.event_id = ${id} order by ee.role, x.name`),
    db.all<ClaimRow>(sql`
      select id, proposition, modality, label, central, time_start as start,
        time_precision as precision, quantity
      from claim where event_id = ${id} and merged_into is null and visibility != 'deleted'
      order by central desc, created_at, id`),
  ]);
  const asserters = await assertersOf(
    db,
    claims.map((c) => c.id)
  );
  const flags = [
    event.type,
    `impact ${event.impact}`,
    event.scheduled ? "scheduled" : null,
    event.background ? "background" : null,
  ].filter(Boolean);
  const text = [
    `${event.id}: "${event.headline}" — ${formatTime(event.start, event.precision)} ${event.precision}${event.place ? ` · ${event.place}` : ""} · ${flags.join(", ")}`,
    `Story ${event.storyId} "${event.storyTitle}"`,
    `Participants: ${participants.length > 0 ? participants.map((p) => `${p.name} (${p.id}) ${p.role}`).join("; ") : "none recorded"}`,
    `Claims (${claims.length}):`,
    ...claims.map((c) => {
      const tags = [
        c.central ? "central" : null,
        c.label ?? "unjudged",
        c.modality,
        c.start === null ? null : formatTime(c.start, c.precision ?? "day"),
        amount(c.quantity),
      ]
        .filter(Boolean)
        .join(", ");
      return `  ${c.id} [${tags}] ${c.proposition} — ${asserters.get(c.id) ?? "no one"}`;
    }),
  ].join("\n");
  return {
    text,
    ids: [
      event.id,
      event.storyId,
      ...participants.map((p) => p.id),
      ...claims.map((c) => c.id),
    ],
    events: [
      {
        id: event.id,
        start: event.start,
        precision: event.precision,
        claims: claims.map((c) => c.id),
      },
    ],
  };
};

interface StoryRow {
  id: string;
  title: string;
  status: string;
  significance: number;
  changed: number;
  events: number;
}

interface EventLineRow {
  id: string;
  headline: string;
  start: number;
  precision: TimePrecision;
  claims: number;
}

const readStory = async (db: Database, id: string): Promise<ToolAnswer> => {
  const [story] = await db.all<StoryRow>(sql`
    select id, title, status, significance,
      coalesce(last_material_at, updated_at) as changed,
      (select count(*) from event e
        where e.story_id = story.id and e.merged_into is null and e.visibility != 'deleted') as events
    from story where id = ${id}`);
  if (!story) {
    return { text: `No story ${id}.`, ids: [] };
  }
  const events = await db.all<EventLineRow>(sql`
    select e.id, e.headline, e.time_start as start, e.time_precision as precision,
      (select count(*) from claim c
        where c.event_id = e.id and c.merged_into is null and c.visibility != 'deleted') as claims
    from event e
    where e.story_id = ${id} and e.merged_into is null and e.visibility != 'deleted'
    order by e.time_start desc, e.id limit ${RECENT}`);
  const text = [
    `${story.id}: "${story.title}" — ${story.status}, significance ${story.significance}, last change ${formatTime(story.changed, "day")}`,
    `Events, newest first (${events.length} of ${story.events}):`,
    ...events.map(
      (e) =>
        `  ${e.id}: "${e.headline}" — ${formatTime(e.start, e.precision)} ${e.precision} · ${e.claims} claims`
    ),
  ].join("\n");
  return {
    text,
    ids: [story.id, ...events.map((e) => e.id)],
    events: events.map((e) => ({
      id: e.id,
      start: e.start,
      precision: e.precision,
      claims: null,
    })),
  };
};

interface EntityRow {
  id: string;
  name: string;
  type: string;
  description: string | null;
  qid: string | null;
  wikidataDescription: string | null;
}

const readEntity = async (db: Database, id: string): Promise<ToolAnswer> => {
  const [entity] = await db.all<EntityRow>(sql`
    select id, name, type, description, qid, wikidata_description as wikidataDescription
    from entity where id = ${id}`);
  if (!entity) {
    return { text: `No entity ${id}.`, ids: [] };
  }
  const [aliases, recent] = await Promise.all([
    db.all<{ alias: string }>(sql`
      select distinct alias from entity_alias where entity_id = ${id} order by alias`),
    db.all<{ id: string; role: string }>(sql`
      select e.id, min(ee.role) as role
      from event_entity ee join event e on e.id = ee.event_id
      where ee.entity_id = ${id} and e.merged_into is null and e.visibility != 'deleted'
      group by e.id order by max(e.time_start) desc, e.id limit ${RECENT}`),
  ]);
  const events = await loadEventLines(
    db,
    recent.map((r) => r.id)
  );
  const roleOf = new Map(recent.map((r) => [r.id, r.role]));
  const wikidata = entity.qid
    ? `Wikidata ${entity.qid}${entity.wikidataDescription ? `: ${entity.wikidataDescription}` : ""}`
    : "no Wikidata ID";
  const text = [
    `${entity.id}: ${entity.name} [${entity.type}]${entity.description ? ` — ${entity.description}` : ""}; ${wikidata}`,
    `Also known as: ${
      aliases
        .map((a) => a.alias)
        .filter((a) => a !== entity.name)
        .join(", ") || "no other names"
    }`,
    `Recent events (${events.length}):`,
    ...events.map((e) => `  ${eventLine(e)} · ${roleOf.get(e.id) ?? ""}`),
  ].join("\n");
  return {
    text,
    ids: [entity.id, ...events.flatMap((e) => [e.id, e.storyId])],
    events: events.map((e) => ({
      id: e.id,
      start: e.start,
      precision: e.precision,
      claims: null,
    })),
  };
};

const READERS: Record<
  MergeableKind,
  ((db: Database, id: string) => Promise<ToolAnswer>) | null
> = {
  event: readEvent,
  story: readStory,
  entity: readEntity,
  claim: null,
  relation: null,
};

export const readRecord = async (
  db: Database,
  id: string
): Promise<ToolAnswer> => {
  const kind = KINDS[id.split("_")[0] ?? ""];
  const read = kind ? READERS[kind] : null;
  if (!(kind && read)) {
    return {
      text: `${id} is not an event (ev_…), story (st_…) or entity (ent_…) ID.`,
      ids: [],
    };
  }
  const found = await liveIds(db, kind, [id]);
  const live = found.get(id);
  if (!live) {
    return { text: `No ${kind} ${id} in the ledger.`, ids: [] };
  }
  const answer = await read(db, live);
  return live === id
    ? answer
    : { ...answer, text: `${id} was merged into ${live}.\n${answer.text}` };
};
