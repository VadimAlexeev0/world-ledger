// The fixture ledger as rows of the real ledger schema (AGENT-LOOP-PLAN.md §11.4): what the seed
// writes to the local D1, and what the read-path test seeds its own database with.
import { createHash } from "node:crypto";

import type { LocalD1 } from "@world-ledger/db/local";
import { document, source, sourceKinds } from "@world-ledger/db/schema/ingest";
import {
  assertion,
  claim,
  claimRelation,
  edition,
  entity,
  event,
  eventEntity,
  eventLink,
  feedEntry,
  relation,
  relationClaim,
  story,
  storyLink,
  storyTopic,
  topic,
} from "@world-ledger/db/schema/ledger";
import { identityKey } from "@world-ledger/ledger/keys";
import {
  entityTypes,
  highImpactKinds,
  modalities,
} from "@world-ledger/ledger/vocabulary";
import {
  entityEditionSchema,
  storyEditionSchema,
} from "@world-ledger/reader/contract";
import {
  fixtureEditorial,
  fixtureRecords,
} from "@world-ledger/reader/fixtures/reader";
import type { InferInsertModel } from "drizzle-orm";
import type { SQLiteTable } from "drizzle-orm/sqlite-core";

// D1 binds at most 100 parameters per statement.
const MAX_PARAMS = 100;
const SEARCH_BATCH = 200;
const UNKNOWN_LANGUAGE = "und";

const records = fixtureRecords;
const editorial = fixtureEditorial;
// A record time as seeded: moved forward so the ledger reads as current.
type Move = (at: number) => Date;

const oneOf = <T extends string>(
  values: readonly T[],
  value: string | null,
  what: string
): T => {
  const found = values.find((v) => v === value);
  if (!found) {
    throw new Error(
      `Fixture ${what} ${String(value)} is not in the schema's list`
    );
  }
  return found;
};

const optionalOneOf = <T extends string>(
  values: readonly T[],
  value: string | null,
  what: string
): T | null => (value === null ? null : oneOf(values, value, what));

const insertAll = async <T extends SQLiteTable>(
  { db }: LocalD1,
  table: T,
  rows: InferInsertModel<T>[]
): Promise<void> => {
  const [first] = rows;
  if (!first) {
    return;
  }
  // Drizzle binds defaults it computes itself (updated times) as parameters too.
  const perRow = Math.max(
    1,
    db.insert(table).values(first).toSQL().params.length
  );
  const size = Math.max(1, Math.floor(MAX_PARAMS / perRow));
  for (let i = 0; i < rows.length; i += size) {
    await db.insert(table).values(rows.slice(i, i + size));
  }
};

// Children first, so foreign keys hold while the tables empty.
const LEDGER_TABLES = [
  "search",
  "story_card",
  "feed_entry",
  "edition",
  "relation_claim",
  "relation",
  "assessment",
  "assertion",
  "claim_relation",
  "claim",
  "event_link",
  "event_entity",
  "event",
  "story_link",
  "story_topic",
  "story",
  "topic",
  "entity_alias",
  "entity",
  "marker",
  "correction",
  "change",
  "document_sketch",
  "document",
  "ingest_run",
  "source",
];

const wipe = async ({ d1 }: LocalD1): Promise<void> => {
  await d1.batch(LEDGER_TABLES.map((t) => d1.prepare(`delete from ${t}`)));
};

const homepageOf = (sourceId: string): string => {
  const url = records.documents.find((d) => d.sourceId === sourceId)?.url;
  return url ? new URL(url).origin : "https://example.invalid";
};

const seedCapture = async (local: LocalD1): Promise<void> => {
  await insertAll(
    local,
    source,
    records.sources.map((s) => ({
      id: s.id,
      name: s.name,
      homepage: homepageOf(s.id),
      kind: oneOf(sourceKinds, s.kind, "source kind"),
      originGroup: s.originGroup,
      bloc: s.bloc,
      // The fixtures keep no country or language for their sources.
      country: "",
      language: UNKNOWN_LANGUAGE,
      feeds: [],
      active: false,
    }))
  );
  await insertAll(
    local,
    document,
    records.documents.map((d) => ({
      id: d.id,
      sourceId: d.sourceId,
      url: d.url,
      fingerprint: createHash("sha256").update(d.url).digest("hex"),
      title: d.title,
      publishedAt: d.publishedAt === null ? null : new Date(d.publishedAt),
      status: "processed" as const,
    }))
  );
};

const seedEntities = async (local: LocalD1): Promise<void> => {
  await insertAll(
    local,
    entity,
    records.entities.map((e) => ({
      id: e.id,
      type: oneOf(entityTypes, e.type, "entity type"),
      name: e.name,
      nameKey: identityKey(e.name),
      qid: e.qid,
      description: e.description,
      wikidataDescription: e.wikidataDescription,
      country: e.country,
      image: e.image,
      longitude: e.coords?.[0] ?? null,
      latitude: e.coords?.[1] ?? null,
    }))
  );
  await insertAll(
    local,
    edition,
    editorial.entities.map((e) => ({
      subjectKind: "entity" as const,
      subjectId: e.id,
      revision: 1,
      body: entityEditionSchema.parse(e),
    }))
  );
};

const seedStories = async (local: LocalD1, moved: Move): Promise<void> => {
  const editions = new Map(editorial.stories.map((s) => [s.id, s]));
  await insertAll(local, topic, records.topics);
  await insertAll(
    local,
    story,
    records.stories.map((s) => ({
      id: s.id,
      title: s.title,
      status: s.status,
      significance: editions.get(s.id)?.significance ?? 2,
      revision: editions.has(s.id) ? 1 : 0,
      lastMaterialAt:
        s.lastMaterialAt === null ? null : moved(s.lastMaterialAt),
    }))
  );
  await insertAll(
    local,
    storyTopic,
    records.stories.flatMap((s) =>
      s.topicIds.map((topicId) => ({ storyId: s.id, topicId }))
    )
  );
  await insertAll(
    local,
    storyLink,
    records.storyLinks.map((l) => ({
      ...l,
      rationale:
        "Read from links between their events when the fixtures were seeded.",
    }))
  );
  await insertAll(
    local,
    edition,
    editorial.stories.map((s) => ({
      subjectKind: "story" as const,
      subjectId: s.id,
      revision: 1,
      body: storyEditionSchema.parse(s),
    }))
  );
};

const seedEvents = async (local: LocalD1, moved: Move): Promise<void> => {
  await insertAll(
    local,
    event,
    records.events.map((e) => ({
      id: e.id,
      storyId: e.storyId,
      headline: e.headline,
      type: e.type,
      family: e.family,
      placeEntityId: e.placeEntityId,
      placeLabel: e.place,
      country: e.country,
      timeStart: new Date(e.timeStart),
      timePrecision: e.timePrecision,
      impact: e.impact,
      scheduled: e.scheduled,
      background: e.background,
      createdAt: moved(e.createdAt),
    }))
  );
  await insertAll(local, eventEntity, records.roles);
  await insertAll(
    local,
    eventLink,
    records.eventLinks.map((l) => ({ ...l, rationale: "" }))
  );
};

const seedClaims = async (local: LocalD1, moved: Move): Promise<void> => {
  const entities = new Set(records.entities.map((e) => e.id));
  await insertAll(
    local,
    claim,
    records.claims.map((c) => ({
      id: c.id,
      eventId: c.eventId,
      proposition: c.proposition,
      modality: oneOf(modalities, c.modality, "modality"),
      central: c.central,
      selfAttested: c.selfAttested,
      highImpact: optionalOneOf(
        highImpactKinds,
        c.highImpact,
        "high-impact kind"
      ),
      quantity: c.quantity,
      timeStart: c.timeStart === null ? null : new Date(c.timeStart),
      timePrecision: c.timePrecision,
      label: c.label,
      createdAt: moved(c.createdAt),
    }))
  );
  await insertAll(local, claimRelation, records.claimRelations);
  // The fixtures keep no sentence numbers or offsets. Each assertion gets a distinct start within
  // its claim and document, which is what the unique index asks of real offsets.
  const starts = new Map<string, number>();
  await insertAll(
    local,
    assertion,
    records.assertions.map((a) => {
      const key = `${a.claimId}|${a.documentId}`;
      const start = starts.get(key) ?? 0;
      starts.set(key, start + a.span.length + 1);
      return {
        id: a.id,
        claimId: a.claimId,
        documentId: a.documentId,
        sourceId: a.sourceId,
        // An actor the fixtures do not hold keeps its label only.
        actorEntityId:
          a.actorEntityId && entities.has(a.actorEntityId)
            ? a.actorEntityId
            : null,
        actorLabel: a.actorLabel,
        relayChain: a.relayChain,
        stance: a.stance,
        sentences: [],
        splitter: "fixture",
        text: a.span,
        textEnglish: a.spanEnglish,
        language: a.language,
        start,
        end: start + a.span.length,
      };
    })
  );
  await insertAll(local, relation, records.relations);
  await insertAll(local, relationClaim, records.relationClaims);
};

const seedFeed = async (local: LocalD1, moved: Move): Promise<void> => {
  const impacts = new Map(records.events.map((e) => [e.id, e.impact]));
  await insertAll(
    local,
    feedEntry,
    records.updates.map((u) => ({
      id: u.id,
      storyId: u.storyId,
      eventId: u.eventId,
      kind: u.kind,
      headline: u.headline,
      claimIds: u.claimIds,
      impact: (u.eventId ? impacts.get(u.eventId) : undefined) ?? "medium",
      createdAt: moved(u.at),
    }))
  );
};

// What the Ledger writer keeps in the FTS5 table: names, titles, headlines and propositions.
const seedSearch = async ({ d1 }: LocalD1): Promise<void> => {
  const headlines = new Map(
    editorial.stories.flatMap((s) => Object.entries(s.eventHeadlines))
  );
  const rows: [string, string, string][] = [
    ...editorial.stories.map((s): [string, string, string] => [
      "story",
      s.id,
      s.title,
    ]),
    ...records.entities.map((e): [string, string, string] => [
      "entity",
      e.id,
      e.name,
    ]),
    ...records.events.map((e): [string, string, string] => [
      "event",
      e.id,
      [e.headline, headlines.get(e.id)].filter(Boolean).join(" "),
    ]),
    ...records.claims.map((c): [string, string, string] => [
      "claim",
      c.id,
      c.proposition,
    ]),
  ];
  for (let i = 0; i < rows.length; i += SEARCH_BATCH) {
    await d1.batch(
      rows
        .slice(i, i + SEARCH_BATCH)
        .map((row) =>
          d1
            .prepare("insert into search (kind, id, text) values (?, ?, ?)")
            .bind(...row)
        )
    );
  }
};

/**
 * Replaces the ledger in a local D1 with the fixture ledger. Record times (when something was
 * written) move forward by `shiftMs`; when things happened stays as captured.
 */
export const seedLedger = async (
  local: LocalD1,
  shiftMs: number
): Promise<void> => {
  const moved: Move = (at) => new Date(at + shiftMs);
  await wipe(local);
  await seedCapture(local);
  await seedEntities(local);
  await seedStories(local, moved);
  await seedEvents(local, moved);
  await seedClaims(local, moved);
  await seedFeed(local, moved);
  await seedSearch(local);
};

/** When the fixtures were captured: the "now" their views were written for. */
export const { capturedAt } = records;
