import type { quantityBounds } from "@world-ledger/domain/vocabulary";
import {
  agents,
  claimRelationKinds,
  correctionActions,
  correctionStatuses,
  entityRoles,
  entityTypes,
  eventLinkTypes,
  highImpactKinds,
  impacts,
  markerKinds,
  markerOrigins,
  markerStatuses,
  modalities,
  relationStances,
  sessionStatuses,
  stances,
  storyLinkTypes,
  storyStatuses,
  subjectKinds,
  timePrecisions,
  trustLabels,
  updateKinds,
  visibilities,
} from "@world-ledger/domain/vocabulary";
import type { WikidataItem } from "@world-ledger/domain/wikidata";
import { sql } from "drizzle-orm";
import {
  index,
  integer,
  primaryKey,
  real,
  sqliteTable,
  text,
  uniqueIndex,
} from "drizzle-orm/sqlite-core";

import { document, source } from "./ingest";

// The ledger (ARCHITECTURE.md §3). Records are written only by the Ledger writer; every write
// appends a `change`. Pages are projections over these tables, rebuilt by code.

const now = sql`(cast(unixepoch('subsecond') * 1000 as integer))`;

const createdAt = () =>
  integer("created_at", { mode: "timestamp_ms" }).default(now).notNull();
const updatedAt = () =>
  integer("updated_at", { mode: "timestamp_ms" })
    .default(now)
    .$onUpdate(() => new Date())
    .notNull();
const visibility = () =>
  text("visibility", { enum: visibilities }).notNull().default("visible");

export interface Quantity {
  value: number;
  // The top of a range ("12 to 15"), or null.
  upper: number | null;
  bound: (typeof quantityBounds)[number];
  // What is counted, in a few words: "people killed", "drones intercepted".
  measure: string;
}

export interface RelayLink {
  label: string;
  entityId: string | null;
}

export interface EntityImage {
  url: string;
  // The Commons file, for attribution.
  file: string;
}

export const entity = sqliteTable(
  "entity",
  {
    id: text("id").primaryKey(),
    type: text("type", { enum: entityTypes }).notNull(),
    name: text("name").notNull(),
    // identityKey(name), for exact lookups.
    nameKey: text("name_key").notNull(),
    qid: text("qid").unique(),
    // One line of ours: what it is, for a reader who has never heard of it.
    description: text("description"),
    wikidataDescription: text("wikidata_description"),
    // ISO 3166-1 alpha-2, where it belongs to one country.
    country: text("country"),
    image: text("image", { mode: "json" }).$type<EntityImage>(),
    longitude: real("longitude"),
    latitude: real("latitude"),
    // Its Wikidata item as the entity editor last read it: the facts a profile may cite by Q…/P….
    wikidata: text("wikidata", { mode: "json" }).$type<WikidataItem>(),
    enrichedAt: integer("enriched_at", { mode: "timestamp_ms" }),
    mergedInto: text("merged_into"),
    visibility: visibility(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (table) => [
    index("entity_name_key_idx").on(table.nameKey),
    index("entity_created_idx").on(table.createdAt),
  ]
);

export const entityAlias = sqliteTable(
  "entity_alias",
  {
    // identityKey(alias).
    aliasKey: text("alias_key").notNull(),
    entityId: text("entity_id")
      .notNull()
      .references(() => entity.id),
    alias: text("alias").notNull(),
    language: text("language"),
  },
  (table) => [
    primaryKey({ columns: [table.aliasKey, table.entityId] }),
    index("entity_alias_entity_idx").on(table.entityId),
  ]
);

export const topic = sqliteTable("topic", {
  id: text("id").primaryKey(),
  slug: text("slug").notNull().unique(),
  name: text("name").notNull(),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

export const story = sqliteTable(
  "story",
  {
    id: text("id").primaryKey(),
    // The working title until the story editor's first edition.
    title: text("title").notNull(),
    status: text("status", { enum: storyStatuses })
      .notNull()
      .default("developing"),
    // The editor's weight among top stories: 1 (minor) to 5 (defining).
    significance: integer("significance").notNull().default(2),
    // The current edition's revision; 0 before the first.
    revision: integer("revision").notNull().default(0),
    lastMaterialAt: integer("last_material_at", { mode: "timestamp_ms" }),
    mergedInto: text("merged_into"),
    visibility: visibility(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (table) => [index("story_updated_idx").on(table.updatedAt)]
);

export const storyTopic = sqliteTable(
  "story_topic",
  {
    storyId: text("story_id")
      .notNull()
      .references(() => story.id),
    topicId: text("topic_id")
      .notNull()
      .references(() => topic.id),
  },
  (table) => [
    primaryKey({ columns: [table.storyId, table.topicId] }),
    index("story_topic_topic_idx").on(table.topicId),
  ]
);

export const storyLink = sqliteTable(
  "story_link",
  {
    fromStoryId: text("from_story_id")
      .notNull()
      .references(() => story.id),
    toStoryId: text("to_story_id")
      .notNull()
      .references(() => story.id),
    type: text("type", { enum: storyLinkTypes }).notNull(),
    rationale: text("rationale").notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.fromStoryId, table.toStoryId, table.type] }),
    index("story_link_to_idx").on(table.toStoryId),
  ]
);

export const event = sqliteTable(
  "event",
  {
    id: text("id").primaryKey(),
    storyId: text("story_id")
      .notNull()
      .references(() => story.id),
    headline: text("headline").notNull(),
    // Occurrence type and its family (taxonomy.ts).
    type: text("type").notNull(),
    family: text("family").notNull(),
    placeEntityId: text("place_entity_id").references(() => entity.id),
    placeLabel: text("place_label"),
    country: text("country"),
    timeStart: integer("time_start", { mode: "timestamp_ms" }).notNull(),
    timeEnd: integer("time_end", { mode: "timestamp_ms" }),
    timePrecision: text("time_precision", { enum: timePrecisions }).notNull(),
    impact: text("impact", { enum: impacts }).notNull(),
    // Planned and not yet begun.
    scheduled: integer("scheduled", { mode: "boolean" })
      .notNull()
      .default(false),
    // Known only from later reports' background, not reported as news.
    background: integer("background", { mode: "boolean" })
      .notNull()
      .default(false),
    mergedInto: text("merged_into"),
    visibility: visibility(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (table) => [
    index("event_story_idx").on(table.storyId, table.timeStart),
    index("event_time_idx").on(table.timeStart),
    index("event_created_idx").on(table.createdAt),
    index("event_scheduled_idx").on(table.scheduled, table.timeStart),
  ]
);

export const eventEntity = sqliteTable(
  "event_entity",
  {
    eventId: text("event_id")
      .notNull()
      .references(() => event.id),
    entityId: text("entity_id")
      .notNull()
      .references(() => entity.id),
    role: text("role", { enum: entityRoles }).notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.eventId, table.entityId, table.role] }),
    index("event_entity_entity_idx").on(table.entityId, table.eventId),
  ]
);

export const eventLink = sqliteTable(
  "event_link",
  {
    fromEventId: text("from_event_id")
      .notNull()
      .references(() => event.id),
    toEventId: text("to_event_id")
      .notNull()
      .references(() => event.id),
    type: text("type", { enum: eventLinkTypes }).notNull(),
    rationale: text("rationale").notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.fromEventId, table.toEventId, table.type] }),
    index("event_link_to_idx").on(table.toEventId),
  ]
);

export const claim = sqliteTable(
  "claim",
  {
    id: text("id").primaryKey(),
    eventId: text("event_id")
      .notNull()
      .references(() => event.id),
    // Its content only; who says it lives in its assertions, so a denial denies the same claim.
    proposition: text("proposition").notNull(),
    modality: text("modality", { enum: modalities }).notNull(),
    // What reports lead with.
    central: integer("central", { mode: "boolean" }).notNull().default(false),
    // That a party itself said, decided or did something (BASELINE §5.1).
    selfAttested: integer("self_attested", { mode: "boolean" })
      .notNull()
      .default(false),
    highImpact: text("high_impact", { enum: highImpactKinds }),
    quantity: text("quantity", { mode: "json" }).$type<Quantity>(),
    timeStart: integer("time_start", { mode: "timestamp_ms" }),
    timePrecision: text("time_precision", { enum: timePrecisions }),
    // Derived by rules from the latest assessment; null until the editor first judges it.
    label: text("label", { enum: trustLabels }),
    labelChangedAt: integer("label_changed_at", { mode: "timestamp_ms" }),
    // The evidence key its last judgement saw; a new key means it is judged again.
    judgedKey: text("judged_key"),
    mergedInto: text("merged_into"),
    visibility: visibility(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (table) => [
    index("claim_event_idx").on(table.eventId),
    index("claim_created_idx").on(table.createdAt),
  ]
);

export const claimRelation = sqliteTable(
  "claim_relation",
  {
    claimId: text("claim_id")
      .notNull()
      .references(() => claim.id),
    otherClaimId: text("other_claim_id")
      .notNull()
      .references(() => claim.id),
    kind: text("kind", { enum: claimRelationKinds }).notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.claimId, table.otherClaimId] }),
    index("claim_relation_other_idx").on(table.otherClaimId),
  ]
);

export const assertion = sqliteTable(
  "assertion",
  {
    id: text("id").primaryKey(),
    claimId: text("claim_id")
      .notNull()
      .references(() => claim.id),
    documentId: text("document_id")
      .notNull()
      .references(() => document.id),
    sourceId: text("source_id")
      .notNull()
      .references(() => source.id),
    actorEntityId: text("actor_entity_id").references(() => entity.id),
    actorLabel: text("actor_label").notNull(),
    // From the actor to the publishing outlet: "officials" → Reuters → Dawn.
    relayChain: text("relay_chain", { mode: "json" })
      .$type<RelayLink[]>()
      .notNull(),
    stance: text("stance", { enum: stances }).notNull(),
    // The cited sentence numbers, under the splitter version.
    sentences: text("sentences", { mode: "json" }).$type<number[]>().notNull(),
    splitter: text("splitter").notNull(),
    // Verbatim text from the body: the sentences, or the quote inside them.
    text: text("text").notNull(),
    textEnglish: text("text_english"),
    language: text("language"),
    start: integer("start").notNull(),
    end: integer("end").notNull(),
    quoted: integer("quoted", { mode: "boolean" }).notNull().default(false),
    visibility: visibility(),
    createdAt: createdAt(),
  },
  (table) => [
    uniqueIndex("assertion_unique").on(
      table.claimId,
      table.documentId,
      table.start
    ),
    index("assertion_claim_idx").on(table.claimId),
    index("assertion_document_idx").on(table.documentId),
    index("assertion_actor_idx").on(table.actorEntityId),
  ]
);

// Append-only: every judgement a claim received, with the label the rules gave it.
export const assessment = sqliteTable(
  "assessment",
  {
    id: text("id").primaryKey(),
    claimId: text("claim_id")
      .notNull()
      .references(() => claim.id),
    dimensions: text("dimensions", { mode: "json" })
      .$type<Record<string, unknown>>()
      .notNull(),
    incentives: text("incentives", { mode: "json" })
      .$type<{ party: string; gains: string; alignment: string }[]>()
      .notNull(),
    rationale: text("rationale").notNull(),
    label: text("label", { enum: trustLabels }).notNull(),
    rulesVersion: text("rules_version").notNull(),
    evidenceKey: text("evidence_key").notNull(),
    sessionId: text("session_id"),
    createdAt: createdAt(),
  },
  (table) => [index("assessment_claim_idx").on(table.claimId, table.createdAt)]
);

export const relation = sqliteTable(
  "relation",
  {
    id: text("id").primaryKey(),
    subjectId: text("subject_id")
      .notNull()
      .references(() => entity.id),
    // A v1 type, or a proposed one (flagged).
    type: text("type").notNull(),
    objectId: text("object_id")
      .notNull()
      .references(() => entity.id),
    // Dates as reports give them: "2015", "2026-10", "2026-10-17".
    validFrom: text("valid_from"),
    validTo: text("valid_to"),
    // Why a type outside the v1 list was used; set means flagged for the owner's second look.
    proposedReason: text("proposed_reason"),
    label: text("label", { enum: trustLabels }),
    // A duplicate folded into another, as when two entities it joins are merged.
    mergedInto: text("merged_into"),
    visibility: visibility(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (table) => [
    uniqueIndex("relation_unique").on(
      table.subjectId,
      table.type,
      table.objectId
    ),
    index("relation_object_idx").on(table.objectId),
  ]
);

export const relationClaim = sqliteTable(
  "relation_claim",
  {
    relationId: text("relation_id")
      .notNull()
      .references(() => relation.id),
    claimId: text("claim_id")
      .notNull()
      .references(() => claim.id),
    stance: text("stance", { enum: relationStances }).notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.relationId, table.claimId] }),
    index("relation_claim_claim_idx").on(table.claimId),
  ]
);

// Append-only text for a story, entity or topic. A story's body is its whole editorial
// (packages/domain contracts); the current edition is the one at the subject's revision.
export const edition = sqliteTable(
  "edition",
  {
    subjectKind: text("subject_kind", {
      enum: ["story", "entity", "topic"],
    }).notNull(),
    subjectId: text("subject_id").notNull(),
    revision: integer("revision").notNull(),
    body: text("body", { mode: "json" }).$type<unknown>().notNull(),
    sessionId: text("session_id"),
    createdAt: createdAt(),
  },
  (table) => [
    primaryKey({
      columns: [table.subjectKind, table.subjectId, table.revision],
    }),
  ]
);

// The feed: material updates as they land.
export const feedEntry = sqliteTable(
  "feed_entry",
  {
    id: text("id").primaryKey(),
    storyId: text("story_id")
      .notNull()
      .references(() => story.id),
    eventId: text("event_id").references(() => event.id),
    kind: text("kind", { enum: updateKinds }).notNull(),
    headline: text("headline").notNull(),
    claimIds: text("claim_ids", { mode: "json" }).$type<string[]>().notNull(),
    impact: text("impact", { enum: impacts }).notNull(),
    sessionId: text("session_id"),
    visibility: visibility(),
    createdAt: createdAt(),
  },
  (table) => [
    index("feed_entry_created_idx").on(table.createdAt, table.id),
    index("feed_entry_story_idx").on(table.storyId, table.createdAt),
  ]
);

export const marker = sqliteTable(
  "marker",
  {
    id: text("id").primaryKey(),
    subjectKind: text("subject_kind", { enum: subjectKinds }).notNull(),
    subjectId: text("subject_id").notNull(),
    kind: text("kind", { enum: markerKinds }).notNull(),
    origin: text("origin", { enum: markerOrigins }).notNull(),
    reason: text("reason").notNull(),
    // What it rests on: sentence citations or ledger IDs.
    evidence: text("evidence", { mode: "json" }).$type<unknown>(),
    // 1 (look soon) to 3 (when convenient).
    priority: integer("priority").notNull().default(2),
    // A model's note on a rule marker.
    note: text("note"),
    status: text("status", { enum: markerStatuses }).notNull().default("open"),
    // Why a model or the owner dismissed it.
    dismissal: text("dismissal"),
    createdAt: createdAt(),
    resolvedAt: integer("resolved_at", { mode: "timestamp_ms" }),
  },
  (table) => [
    index("marker_status_idx").on(table.status, table.createdAt),
    index("marker_subject_idx").on(table.subjectKind, table.subjectId),
  ]
);

export const correction = sqliteTable(
  "correction",
  {
    id: text("id").primaryKey(),
    subjectKind: text("subject_kind", { enum: subjectKinds }).notNull(),
    subjectId: text("subject_id").notNull(),
    action: text("action", { enum: correctionActions }).notNull(),
    // The edit, as before and after, for an audit edit; what an undo reverses.
    payload: text("payload", { mode: "json" }).$type<unknown>(),
    status: text("status", { enum: correctionStatuses }).notNull(),
    // A user ID for the owner, a session ID for the auditor.
    author: text("author").notNull(),
    reason: text("reason"),
    createdAt: createdAt(),
    decidedAt: integer("decided_at", { mode: "timestamp_ms" }),
  },
  (table) => [
    index("correction_subject_idx").on(table.subjectKind, table.subjectId),
    index("correction_status_idx").on(table.status, table.createdAt),
  ]
);

// What a write returned beyond the IDs it touched: the ledger ID each of the writer's input keys
// became, and the impact it brought each story it touched.
export interface ChangeReceipt {
  ids: Record<string, string>;
  impact: Record<string, (typeof impacts)[number]>;
}

// The write log: one row per Ledger write, numbered by the ledger clock.
export const change = sqliteTable(
  "change",
  {
    seq: integer("seq").primaryKey(),
    kind: text("kind").notNull(),
    // A session ID, or the owner's user ID.
    actor: text("actor").notNull(),
    // Idempotency: a replayed write with the same key returns the first receipt.
    key: text("key").notNull().unique(),
    touched: text("touched", { mode: "json" })
      .$type<Partial<Record<(typeof subjectKinds)[number], string[]>>>()
      .notNull(),
    receipt: text("receipt", { mode: "json" }).$type<ChangeReceipt>(),
    createdAt: createdAt(),
  },
  (table) => [index("change_created_idx").on(table.createdAt)]
);

export const agentSession = sqliteTable(
  "agent_session",
  {
    id: text("id").primaryKey(),
    agent: text("agent", { enum: agents }).notNull(),
    subjectKind: text("subject_kind", { enum: subjectKinds }).notNull(),
    subjectId: text("subject_id").notNull(),
    status: text("status", { enum: sessionStatuses })
      .notNull()
      .default("running"),
    // Why it was skipped or failed, or what it did.
    outcome: text("outcome"),
    turns: integer("turns").notNull().default(0),
    inputTokens: integer("input_tokens").notNull().default(0),
    cachedTokens: integer("cached_tokens").notNull().default(0),
    outputTokens: integer("output_tokens").notNull().default(0),
    reasoningTokens: integer("reasoning_tokens").notNull().default(0),
    costUsd: real("cost_usd").notNull().default(0),
    // How many lines the self-check changed: a quality signal per agent.
    checkChanges: integer("check_changes").notNull().default(0),
    transcriptKey: text("transcript_key"),
    // The prompt revision it ran with (LEARNING-PLAN.md §6.1); null before version control.
    promptRevision: text("prompt_revision"),
    startedAt: integer("started_at", { mode: "timestamp_ms" })
      .default(now)
      .notNull(),
    endedAt: integer("ended_at", { mode: "timestamp_ms" }),
  },
  (table) => [
    index("agent_session_subject_idx").on(table.subjectKind, table.subjectId),
    index("agent_session_started_idx").on(table.startedAt),
    index("agent_session_status_idx").on(table.status, table.startedAt),
  ]
);

export const agentTurn = sqliteTable(
  "agent_turn",
  {
    sessionId: text("session_id")
      .notNull()
      .references(() => agentSession.id),
    n: integer("n").notNull(),
    phase: text("phase").notNull(),
    model: text("model").notNull(),
    provider: text("provider"),
    effort: text("effort"),
    inputTokens: integer("input_tokens").notNull(),
    cachedTokens: integer("cached_tokens").notNull(),
    outputTokens: integer("output_tokens").notNull(),
    reasoningTokens: integer("reasoning_tokens").notNull(),
    costUsd: real("cost_usd").notNull(),
    latencyMs: integer("latency_ms").notNull(),
    stopReason: text("stop_reason"),
    // read (tools answered), accepted, rejected (with errors), confirmed, revised.
    outcome: text("outcome").notNull(),
    errors: text("errors", { mode: "json" }).$type<string[]>(),
    createdAt: createdAt(),
  },
  (table) => [
    primaryKey({ columns: [table.sessionId, table.n] }),
    index("agent_turn_created_idx").on(table.createdAt),
  ]
);

// Projection: each story's home card and the inputs its ranking needs.
export const storyCard = sqliteTable(
  "story_card",
  {
    storyId: text("story_id")
      .primaryKey()
      .references(() => story.id),
    card: text("card", { mode: "json" }).$type<unknown>().notNull(),
    topicIds: text("topic_ids", { mode: "json" }).$type<string[]>().notNull(),
    significance: integer("significance").notNull(),
    // The highest impact among its events of the last day.
    impact: text("impact", { enum: impacts }).notNull(),
    // Independent origin groups reporting it over the last day.
    origins: integer("origins").notNull(),
    lastMaterialAt: integer("last_material_at", {
      mode: "timestamp_ms",
    }).notNull(),
    visible: integer("visible", { mode: "boolean" }).notNull().default(true),
    updatedAt: updatedAt(),
  },
  (table) => [index("story_card_material_idx").on(table.lastMaterialAt)]
);
