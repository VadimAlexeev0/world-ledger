import type { Database } from "@world-ledger/db";
import type { ResolvedJudgement } from "@world-ledger/domain/contracts/check-judge";
import type {
  Edition,
  OutsideClaim,
  RelatedStory,
  StoryAssertion,
  StoryClaim,
  StoryEntity,
  StoryEvent,
  StoryRelation,
  StorySource,
  StoryView,
  TopicEntry,
} from "@world-ledger/domain/contracts/story";
import type { JudgedDimensions } from "@world-ledger/domain/trust";
import type {
  ClaimRelationKind,
  EntityRole,
  EntityType,
  HighImpactKind,
  Impact,
  Modality,
  RelationStance,
  Stance,
  StoryLinkType,
  StoryStatus,
  TimePrecision,
  TrustLabel,
} from "@world-ledger/domain/vocabulary";
import { sql } from "drizzle-orm";

import { ledgerClock } from "../clock";
import { liveIds } from "../live";
import { inList } from "../statements";

// The story as its editor sees it (architecture.md §6), loaded once per session: every visible
// record of the story, the source behind each assertion, the current edition, the stories that share
// its entities, and the ledger's topics. A story merged into another is followed to the one it is.

const RELATED_STORIES = 6;
const RELATED_EVENTS = 25;
const TOPICS = 200;
// Enough of a related event's central claims for code's duplicate check.
const GIST_CHARS = 600;
// Roles that tie a story to an entity; a passing mention does not make stories related.
const TYING_ROLES = ["actor", "target", "affected", "location"];

interface StoryRow {
  id: string;
  title: string;
  status: StoryStatus;
  significance: number;
  revision: number;
  createdAt: number;
  lastMaterialAt: number | null;
}

interface EventRow {
  id: string;
  headline: string;
  type: string;
  start: number;
  precision: TimePrecision;
  placeLabel: string | null;
  placeEntityId: string | null;
  country: string | null;
  impact: Impact;
  scheduled: number;
  background: number;
  createdAt: number;
}

interface ClaimRow {
  id: string;
  eventId: string;
  proposition: string;
  modality: Modality;
  central: number;
  selfAttested: number;
  highImpact: HighImpactKind | null;
  quantity: string | null;
  start: number | null;
  precision: TimePrecision | null;
  label: TrustLabel | null;
  judgedKey: string | null;
  createdAt: number;
}

interface AssertionRow {
  id: string;
  claimId: string;
  documentId: string;
  sourceId: string;
  stance: Stance;
  actorEntityId: string | null;
  actorLabel: string;
  relayChain: string;
  text: string;
  textEnglish: string | null;
  quoted: number;
  publishedAt: number | null;
}

const parse = <T>(raw: string | null): T | null =>
  raw === null ? null : (JSON.parse(raw) as T);

const loadStory = async (db: Database, id: string) => {
  const [row] = await db.all<StoryRow>(sql`
    select id, title, status, significance, revision, created_at as createdAt,
      last_material_at as lastMaterialAt
    from story where id = ${id}`);
  return row ?? null;
};

const loadEdition = async (db: Database, story: StoryRow) => {
  if (story.revision === 0) {
    return { edition: null, editedAt: null };
  }
  const [row] = await db.all<{ body: string; createdAt: number }>(sql`
    select body, created_at as createdAt from edition
    where subject_kind = 'story' and subject_id = ${story.id} and revision = ${story.revision}`);
  return row
    ? { edition: JSON.parse(row.body) as Edition, editedAt: row.createdAt }
    : { edition: null, editedAt: null };
};

const loadEvents = async (
  db: Database,
  storyId: string
): Promise<StoryEvent[]> => {
  const rows = await db.all<EventRow>(sql`
    select id, headline, type, time_start as start, time_precision as precision,
      place_label as placeLabel, place_entity_id as placeEntityId, country, impact,
      scheduled, background, created_at as createdAt
    from event
    where story_id = ${storyId} and merged_into is null and visibility = 'visible'
    order by time_start, created_at`);
  const participants = await db.all<{
    eventId: string;
    entityId: string;
    role: EntityRole;
  }>(sql`
    select event_id as eventId, entity_id as entityId, role from event_entity
    where event_id in ${inList(rows.map((r) => r.id))}`);
  return rows.map((r) => ({
    id: r.id,
    headline: r.headline,
    type: r.type,
    time: { start: r.start, precision: r.precision },
    placeLabel: r.placeLabel,
    placeEntityId: r.placeEntityId,
    country: r.country,
    impact: r.impact,
    scheduled: Boolean(r.scheduled),
    background: Boolean(r.background),
    createdAt: r.createdAt,
    participants: participants
      .filter((p) => p.eventId === r.id)
      .map((p) => ({ entityId: p.entityId, role: p.role })),
  }));
};

const loadClaims = async (db: Database, eventIds: string[]) => {
  const rows = await db.all<ClaimRow>(sql`
    select id, event_id as eventId, proposition, modality, central,
      self_attested as selfAttested, high_impact as highImpact, quantity,
      time_start as start, time_precision as precision, label, judged_key as judgedKey,
      created_at as createdAt
    from claim
    where event_id in ${inList(eventIds)} and merged_into is null and visibility = 'visible'
    order by created_at, id`);
  const ids = rows.map((r) => r.id);
  const [judged, relations] = await Promise.all([
    db.all<{
      claimId: string;
      dimensions: string;
      rationale: string;
      incentives: string | null;
    }>(sql`
      select a.claim_id as claimId, a.dimensions, a.rationale, a.incentives from assessment a
      where a.claim_id in ${inList(ids)}
        and a.created_at = (select max(b.created_at) from assessment b where b.claim_id = a.claim_id)`),
    db.all<{ claimId: string; otherId: string; kind: ClaimRelationKind }>(sql`
      select claim_id as claimId, other_claim_id as otherId, kind from claim_relation
      where claim_id in ${inList(ids)} or other_claim_id in ${inList(ids)}`),
  ]);
  const dimensions = new Map(
    judged.map((j) => [j.claimId, JSON.parse(j.dimensions) as JudgedDimensions])
  );
  const reasons = new Map(
    judged.map((j) => [
      j.claimId,
      {
        rationale: j.rationale,
        // Stored as JSON, and null for judgements that named none.
        incentives: (j.incentives
          ? (JSON.parse(j.incentives) ?? [])
          : []) as ResolvedJudgement["incentives"],
      },
    ])
  );
  const claims: StoryClaim[] = rows.map((r) => ({
    id: r.id,
    eventId: r.eventId,
    proposition: r.proposition,
    modality: r.modality,
    central: Boolean(r.central),
    selfAttested: Boolean(r.selfAttested),
    highImpact: r.highImpact,
    quantity: parse(r.quantity),
    time:
      r.start === null
        ? null
        : { start: r.start, precision: r.precision ?? "day" },
    label: r.label,
    judgedKey: r.judgedKey,
    judged: dimensions.get(r.id) ?? null,
    judgedWhy: reasons.get(r.id) ?? null,
    createdAt: r.createdAt,
    rivals: relations.flatMap((x) => {
      if (x.claimId === r.id) {
        return [{ claimId: x.otherId, kind: x.kind }];
      }
      return x.otherId === r.id ? [{ claimId: x.claimId, kind: x.kind }] : [];
    }),
  }));
  return claims;
};

const loadOutside = (
  db: Database,
  claims: StoryClaim[]
): Promise<OutsideClaim[]> => {
  const mine = new Set(claims.map((c) => c.id));
  const others = [
    ...new Set(claims.flatMap((c) => c.rivals.map((r) => r.claimId))),
  ].filter((id) => !mine.has(id));
  return db.all<OutsideClaim>(sql`
    select c.id, c.proposition, c.label, e.story_id as storyId
    from claim c join event e on e.id = c.event_id
    where c.id in ${inList(others)}`);
};

const loadAssertions = async (
  db: Database,
  claimIds: string[]
): Promise<StoryAssertion[]> => {
  const rows = await db.all<AssertionRow>(sql`
    select a.id, a.claim_id as claimId, a.document_id as documentId, a.source_id as sourceId,
      a.stance, a.actor_entity_id as actorEntityId, a.actor_label as actorLabel,
      a.relay_chain as relayChain, a.text, a.text_english as textEnglish, a.quoted,
      d.published_at as publishedAt
    from assertion a join document d on d.id = a.document_id
    where a.claim_id in ${inList(claimIds)} and a.visibility = 'visible'
    order by a.created_at, a.id`);
  return rows.map((r) => ({
    id: r.id,
    claimId: r.claimId,
    documentId: r.documentId,
    sourceId: r.sourceId,
    stance: r.stance,
    actorEntityId: r.actorEntityId,
    actorLabel: r.actorLabel,
    via: (parse<{ label: string }[]>(r.relayChain) ?? []).map((l) => l.label),
    text: r.text,
    textEnglish: r.textEnglish,
    quoted: Boolean(r.quoted),
    publishedAt: r.publishedAt,
  }));
};

const loadSources = (db: Database, ids: string[]): Promise<StorySource[]> =>
  db.all<StorySource>(sql`
    select id, name, kind, bloc, origin_group as originGroup, country
    from source where id in ${inList(ids)}`);

const loadEntities = async (
  db: Database,
  ids: string[]
): Promise<StoryEntity[]> => {
  const rows = await db.all<{
    id: string;
    name: string;
    type: EntityType;
    description: string | null;
    country: string | null;
    hasCoords: number;
  }>(sql`
    select id, name, type, coalesce(description, wikidata_description) as description, country,
      (longitude is not null and latitude is not null) as hasCoords
    from entity where id in ${inList(ids)}
    order by name`);
  return rows.map((r) => ({ ...r, hasCoords: Boolean(r.hasCoords) }));
};

const loadRelations = async (
  db: Database,
  claimIds: string[]
): Promise<StoryRelation[]> => {
  const touched = await db.all<{ relationId: string }>(sql`
    select distinct relation_id as relationId from relation_claim
    where claim_id in ${inList(claimIds)}`);
  const ids = touched.map((t) => t.relationId);
  const [relations, backing] = await Promise.all([
    db.all<{
      id: string;
      subjectId: string;
      type: string;
      objectId: string;
      label: TrustLabel | null;
      validFrom: string | null;
      validTo: string | null;
    }>(sql`
      select id, subject_id as subjectId, type, object_id as objectId, label,
        valid_from as validFrom, valid_to as validTo
      from relation
      where id in ${inList(ids)} and merged_into is null and visibility != 'deleted'
      order by created_at, id`),
    db.all<{
      relationId: string;
      claimId: string;
      stance: RelationStance;
      label: TrustLabel | null;
    }>(sql`
      select rc.relation_id as relationId, rc.claim_id as claimId, rc.stance, c.label
      from relation_claim rc join claim c on c.id = rc.claim_id
      where rc.relation_id in ${inList(ids)}
        and c.merged_into is null and c.visibility != 'deleted'`),
  ]);
  return relations.map((r) => ({
    ...r,
    claims: backing
      .filter((b) => b.relationId === r.id)
      .map(({ claimId, stance, label }) => ({ claimId, stance, label })),
  }));
};

const loadRelated = async (
  db: Database,
  storyId: string,
  entityIds: string[]
): Promise<RelatedStory[]> => {
  const shared = await db.all<{ id: string; shared: number }>(sql`
    select e.story_id as id, count(distinct ee.entity_id) as shared
    from event_entity ee join event e on e.id = ee.event_id
    join story s on s.id = e.story_id
    where ee.entity_id in ${inList(entityIds)} and ee.role in ${inList(TYING_ROLES)}
      and e.story_id != ${storyId} and e.merged_into is null and e.visibility = 'visible'
      and s.merged_into is null and s.visibility = 'visible'
    group by e.story_id order by shared desc, e.story_id limit ${RELATED_STORIES}`);
  return Promise.all(
    shared.map(async ({ id }): Promise<RelatedStory> => {
      const [story, events, names, edited] = await Promise.all([
        loadStory(db, id),
        db.all<
          EventRow & {
            claims: number;
            participants: string | null;
            gist: string | null;
          }
        >(sql`
          select e.id, e.headline, e.type, e.time_start as start, e.time_precision as precision,
            e.place_label as placeLabel, e.background, e.scheduled, e.created_at as createdAt,
            (select count(*) from claim c
              where c.event_id = e.id and c.merged_into is null and c.visibility = 'visible') as claims,
            (select group_concat(distinct ee.entity_id) from event_entity ee
              where ee.event_id = e.id) as participants,
            (select substr(group_concat(c.proposition, ' '), 1, ${GIST_CHARS}) from claim c
              where c.event_id = e.id and c.central = 1 and c.merged_into is null
                and c.visibility = 'visible') as gist
          from event e
          where e.story_id = ${id} and e.merged_into is null and e.visibility = 'visible'
          order by e.time_start desc, e.id`),
        db.all<{ name: string }>(sql`
          select distinct x.name from event_entity ee
          join event e on e.id = ee.event_id join entity x on x.id = ee.entity_id
          where e.story_id = ${id} and ee.entity_id in ${inList(entityIds)}
            and ee.role in ${inList(TYING_ROLES)}
          order by x.name`),
        db.all<{ createdAt: number }>(sql`
          select ed.created_at as createdAt from edition ed join story s on s.id = ed.subject_id
          where ed.subject_kind = 'story' and ed.subject_id = ${id} and ed.revision = s.revision`),
      ]);
      return {
        id,
        title: story?.title ?? id,
        status: story?.status ?? "developing",
        revision: story?.revision ?? 0,
        createdAt: story?.createdAt ?? 0,
        editedAt: edited[0]?.createdAt ?? null,
        total: events.length,
        events: events.slice(0, RELATED_EVENTS).map((e) => ({
          id: e.id,
          headline: e.headline,
          type: e.type,
          time: { start: e.start, precision: e.precision },
          placeLabel: e.placeLabel,
          background: Boolean(e.background),
          scheduled: Boolean(e.scheduled),
          createdAt: e.createdAt,
          claims: e.claims,
          participants: e.participants?.split(",") ?? [],
          gist: e.gist ?? "",
        })),
        shared: names.map((n) => n.name),
      };
    })
  );
};

const loadTopics = (db: Database): Promise<TopicEntry[]> =>
  db.all<TopicEntry>(sql`
    select t.id, t.slug, t.name,
      (select count(*) from story_topic st where st.topic_id = t.id) as stories
    from topic t order by stories desc, t.name limit ${TOPICS}`);

/** The story's view for its editor, or null when the story is gone. */
export const loadStoryView = async (
  db: Database,
  storyId: string,
  now: number = Date.now()
): Promise<StoryView | null> => {
  const found = await liveIds(db, "story", [storyId]);
  const live = found.get(storyId);
  const story = live ? await loadStory(db, live) : null;
  if (!story) {
    return null;
  }
  const [clock, { edition, editedAt }, events] = await Promise.all([
    ledgerClock(db),
    loadEdition(db, story),
    loadEvents(db, story.id),
  ]);
  const claims = await loadClaims(
    db,
    events.map((e) => e.id)
  );
  const claimIds = claims.map((c) => c.id);
  const [assertions, relations, outside] = await Promise.all([
    loadAssertions(db, claimIds),
    loadRelations(db, claimIds),
    loadOutside(db, claims),
  ]);
  const entityIds = [
    ...new Set([
      ...events.flatMap((e) => [
        ...e.participants.map((p) => p.entityId),
        ...(e.placeEntityId ? [e.placeEntityId] : []),
      ]),
      ...assertions.flatMap((a) => (a.actorEntityId ? [a.actorEntityId] : [])),
      ...relations.flatMap((r) => [r.subjectId, r.objectId]),
    ]),
  ];
  const [entities, sources, related, topics, storyTopics, storyLinks] =
    await Promise.all([
      loadEntities(db, entityIds),
      loadSources(db, [...new Set(assertions.map((a) => a.sourceId))]),
      loadRelated(db, story.id, entityIds),
      loadTopics(db),
      db.all<{ id: string }>(sql`
        select topic_id as id from story_topic where story_id = ${story.id}`),
      db.all<{ toStoryId: string; type: StoryLinkType; rationale: string }>(sql`
        select to_story_id as toStoryId, type, rationale from story_link
        where from_story_id = ${story.id}`),
    ]);
  return {
    story,
    edition,
    editedAt,
    clock,
    loadedAt: now,
    events,
    claims,
    assertions,
    sources,
    entities,
    relations,
    outside,
    related,
    topics,
    storyTopics: storyTopics.map((t) => t.id),
    storyLinks,
  };
};
