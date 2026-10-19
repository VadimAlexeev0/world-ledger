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

import { user } from "./auth";
import { document, source } from "./ingest";

const now = sql`(cast(unixepoch('subsecond') * 1000 as integer))`;

const createdAt = () =>
  integer("created_at", { mode: "timestamp_ms" }).default(now).notNull();

const updatedAt = () =>
  integer("updated_at", { mode: "timestamp_ms" })
    .default(now)
    .$onUpdate(() => new Date())
    .notNull();

// ── Entities ────────────────────────────────────────────────────────────────

export const entityTypes = [
  "person",
  "organization",
  "state",
  "armed_group",
  "place",
  "instrument",
] as const;

export type EntityType = (typeof entityTypes)[number];

export const entity = sqliteTable(
  "entity",
  {
    id: text("id").primaryKey(),
    type: text("type", { enum: entityTypes }).notNull(),
    name: text("name").notNull(),
    // Normalized English name; with type, the identity key when no QID exists.
    nameKey: text("name_key").notNull(),
    qid: text("qid").unique(),
    description: text("description"),
    country: text("country"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  // Without a QID, (type, name) is the identity; namesakes with distinct QIDs stay distinct.
  (table) => [
    uniqueIndex("entity_type_name_key")
      .on(table.type, table.nameKey)
      .where(sql`${table.qid} is null`),
    // The registry compares a new entity with those created moments ago.
    index("entity_created_idx").on(table.createdAt),
  ]
);

export const entityAlias = sqliteTable(
  "entity_alias",
  {
    entityId: text("entity_id")
      .notNull()
      .references(() => entity.id, { onDelete: "cascade" }),
    aliasKey: text("alias_key").notNull(),
    alias: text("alias").notNull(),
    language: text("language"),
  },
  (table) => [
    primaryKey({ columns: [table.aliasKey, table.entityId] }),
    index("entity_alias_entity_idx").on(table.entityId),
  ]
);

export const entityPairVerdicts = [
  "pending",
  "same",
  "different",
  "unsure",
] as const;

// Two entities that may be one thing, and what the dedupe sweep decided, so no pair is judged
// twice (§6.4). The IDs are in sorted order; a merged entity takes its pairs with it.
export const entityPair = sqliteTable(
  "entity_pair",
  {
    entityA: text("entity_a")
      .notNull()
      .references(() => entity.id, { onDelete: "cascade" }),
    entityB: text("entity_b")
      .notNull()
      .references(() => entity.id, { onDelete: "cascade" }),
    verdict: text("verdict", { enum: entityPairVerdicts })
      .notNull()
      .default("pending"),
    reason: text("reason"),
    createdAt: createdAt(),
    judgedAt: integer("judged_at", { mode: "timestamp_ms" }),
  },
  (table) => [
    primaryKey({ columns: [table.entityA, table.entityB] }),
    index("entity_pair_verdict_idx").on(table.verdict, table.createdAt),
  ]
);

export const mention = sqliteTable(
  "mention",
  {
    id: text("id").primaryKey(),
    documentId: text("document_id")
      .notNull()
      .references(() => document.id),
    entityId: text("entity_id").references(() => entity.id),
    surface: text("surface").notNull(),
    type: text("type", { enum: entityTypes }).notNull(),
    confidence: text("confidence", { enum: ["low", "medium", "high"] }),
    createdAt: createdAt(),
  },
  (table) => [
    index("mention_document_idx").on(table.documentId),
    index("mention_entity_idx").on(table.entityId, table.createdAt),
  ]
);

export const wikidataCache = sqliteTable("wikidata_cache", {
  query: text("query").primaryKey(),
  response: text("response", { mode: "json" }).notNull(),
  fetchedAt: createdAt(),
});

// ── Extraction ──────────────────────────────────────────────────────────────

export const extraction = sqliteTable("extraction", {
  documentId: text("document_id")
    .primaryKey()
    .references(() => document.id),
  promptVersion: text("prompt_version").notNull(),
  model: text("model").notNull(),
  // Verified extraction output: spans that failed verification are already removed.
  output: text("output", { mode: "json" }).notNull(),
  spansTotal: integer("spans_total").notNull(),
  spansDropped: integer("spans_dropped").notNull(),
  createdAt: createdAt(),
});

// ── Topics ──────────────────────────────────────────────────────────────────

export const topic = sqliteTable(
  "topic",
  {
    id: text("id").primaryKey(),
    slug: text("slug").notNull().unique(),
    name: text("name").notNull(),
    // Identity of the subject whatever the word order ("Houthi–Saudi" is "Saudi–Houthi").
    nameKey: text("name_key"),
    createdAt: createdAt(),
  },
  (table) => [uniqueIndex("topic_name_key_idx").on(table.nameKey)]
);

// ── Events ──────────────────────────────────────────────────────────────────

export const timePrecisions = [
  "minute",
  "hour",
  "day",
  "week",
  "month",
  "year",
] as const;

export const levels = ["low", "medium", "high"] as const;
export type Level = (typeof levels)[number];

export const impacts = ["low", "medium", "high", "critical"] as const;
export type Impact = (typeof impacts)[number];

export const event = sqliteTable(
  "event",
  {
    id: text("id").primaryKey(),
    title: text("title").notNull(),
    summary: text("summary").notNull(),
    // Taxonomy code, e.g. "conflict.airstrike"; family is the prefix.
    type: text("type").notNull(),
    family: text("family").notNull(),
    placeName: text("place_name"),
    country: text("country"),
    region: text("region"),
    timeStart: integer("time_start", { mode: "timestamp_ms" }).notNull(),
    timeEnd: integer("time_end", { mode: "timestamp_ms" }),
    timePrecision: text("time_precision", { enum: timePrecisions }).notNull(),
    impact: text("impact", { enum: impacts }).notNull().default("low"),
    boundaryConfidence: text("boundary_confidence", { enum: levels })
      .notNull()
      .default("medium"),
    // Current Understanding: statements each referencing claim IDs.
    understanding: text("understanding", {
      mode: "json",
    }).$type<Understanding>(),
    // Counts of key-claim trust labels, refreshed after assessment.
    trustSummary: text("trust_summary", { mode: "json" }).$type<
      Partial<Record<TrustLabel, number>>
    >(),
    documentCount: integer("document_count").notNull().default(0),
    originGroupCount: integer("origin_group_count").notNull().default(0),
    mergedInto: text("merged_into"),
    lastMaterialAt: integer("last_material_at", { mode: "timestamp_ms" }),
    // Known only from later documents recalling it; cleared when news reporting attaches.
    background: integer("background", { mode: "boolean" })
      .notNull()
      .default(false),
    // Planned or expected and not yet begun; cleared when reporting says it happened.
    scheduled: integer("scheduled", { mode: "boolean" })
      .notNull()
      .default(false),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (table) => [
    index("event_time_idx").on(table.timeStart),
    index("event_family_time_idx").on(table.family, table.timeStart),
    index("event_country_time_idx").on(table.country, table.timeStart),
    index("event_created_idx").on(table.createdAt),
    index("event_material_idx").on(table.lastMaterialAt),
    index("event_scheduled_idx").on(table.scheduled, table.timeStart),
  ]
);

export interface UnderstandingStatement {
  text: string;
  claimIds: string[];
}

export interface Understanding {
  statements: UnderstandingStatement[];
  openQuestions: string[];
  analysis: string | null;
}

export const eventEntityRoles = [
  "actor",
  "target",
  "location",
  "affected",
  "mentioned",
] as const;

export const eventEntity = sqliteTable(
  "event_entity",
  {
    eventId: text("event_id")
      .notNull()
      .references(() => event.id, { onDelete: "cascade" }),
    entityId: text("entity_id")
      .notNull()
      .references(() => entity.id),
    role: text("role", { enum: eventEntityRoles }).notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.eventId, table.entityId, table.role] }),
    index("event_entity_entity_idx").on(table.entityId),
  ]
);

export const eventTopic = sqliteTable(
  "event_topic",
  {
    eventId: text("event_id")
      .notNull()
      .references(() => event.id, { onDelete: "cascade" }),
    topicId: text("topic_id")
      .notNull()
      .references(() => topic.id),
  },
  (table) => [
    primaryKey({ columns: [table.eventId, table.topicId] }),
    index("event_topic_topic_idx").on(table.topicId),
  ]
);

export const eventDocument = sqliteTable(
  "event_document",
  {
    eventId: text("event_id")
      .notNull()
      .references(() => event.id, { onDelete: "cascade" }),
    documentId: text("document_id")
      .notNull()
      .references(() => document.id),
    occurrenceKey: text("occurrence_key").notNull(),
    matchConfidence: text("match_confidence", { enum: levels }).notNull(),
    // Set when the event's integrator has applied this occurrence.
    integratedAt: integer("integrated_at", { mode: "timestamp_ms" }),
    createdAt: createdAt(),
  },
  (table) => [
    primaryKey({
      columns: [table.eventId, table.documentId, table.occurrenceKey],
    }),
    index("event_document_document_idx").on(table.documentId),
  ]
);

export const eventUpdateKinds = [
  "created",
  "claims",
  "context",
  "assessment",
  "correction",
  "materiality",
  "merge",
  "split",
] as const;

export type EventUpdateKind = (typeof eventUpdateKinds)[number];

export const eventUpdate = sqliteTable(
  "event_update",
  {
    id: text("id").primaryKey(),
    eventId: text("event_id")
      .notNull()
      .references(() => event.id),
    kind: text("kind", { enum: eventUpdateKinds }).notNull(),
    material: integer("material", { mode: "boolean" }).notNull(),
    headline: text("headline").notNull(),
    detail: text("detail", { mode: "json" }),
    claimIds: text("claim_ids", { mode: "json" }).$type<string[]>(),
    documentIds: text("document_ids", { mode: "json" }).$type<string[]>(),
    createdAt: createdAt(),
  },
  (table) => [
    index("event_update_stream_idx").on(
      table.material,
      table.createdAt,
      table.id
    ),
    index("event_update_event_idx").on(table.eventId, table.createdAt),
  ]
);

export const eventLinkTypes = [
  "follows",
  "caused_by",
  "retaliation_for",
  "escalation_of",
  "de_escalation_of",
  "response_to",
  "part_of",
  "contradicts",
  "supersedes",
  "related",
] as const;

export type EventLinkType = (typeof eventLinkTypes)[number];

export const eventLink = sqliteTable(
  "event_link",
  {
    id: text("id").primaryKey(),
    fromEventId: text("from_event_id")
      .notNull()
      .references(() => event.id),
    toEventId: text("to_event_id")
      .notNull()
      .references(() => event.id),
    type: text("type", { enum: eventLinkTypes }).notNull(),
    rationale: text("rationale").notNull(),
    confidence: text("confidence", { enum: levels }).notNull(),
    createdAt: createdAt(),
  },
  (table) => [
    uniqueIndex("event_link_unique").on(
      table.fromEventId,
      table.toEventId,
      table.type
    ),
    index("event_link_to_idx").on(table.toEventId),
  ]
);

// ── Claims and assertions ───────────────────────────────────────────────────

export const claimModalities = [
  "fact",
  "allegation",
  "intention",
  "threat",
  "prediction",
  "evaluation",
] as const;

export const highImpactKinds = [
  "casualties",
  "attack_attribution",
  "wmd",
  "leadership_change",
  "territorial_change",
  "nuclear",
] as const;

export const quantityBounds = [
  "exact",
  "about",
  "at_least",
  "at_most",
] as const;

export interface ClaimQuantity {
  value: number;
  // The top of a range ("12 to 15 killed"), else null.
  upper: number | null;
  bound: (typeof quantityBounds)[number];
  // What is counted, in a few English words ("people killed").
  measure: string;
}

export const trustLabels = [
  "confirmed",
  "corroborated",
  "contested",
  "unverified",
  "doubtful",
] as const;

export type TrustLabel = (typeof trustLabels)[number];

export const claim = sqliteTable(
  "claim",
  {
    id: text("id").primaryKey(),
    eventId: text("event_id")
      .notNull()
      .references(() => event.id),
    proposition: text("proposition").notNull(),
    modality: text("modality", { enum: claimModalities }).notNull(),
    highImpact: text("high_impact", { enum: highImpactKinds }),
    // Durable propositions are candidates for thesis matching.
    durable: integer("durable", { mode: "boolean" }).notNull().default(false),
    // The proposition is the asserting party's own act or statement (trust rules-4).
    selfAttested: integer("self_attested", { mode: "boolean" })
      .notNull()
      .default(false),
    // What a reader needs to grasp the event, as against supporting detail: set when any
    // report that carries the claim marks it central.
    central: integer("central", { mode: "boolean" }).notNull().default(false),
    // The one figure the claim turns on, from its founding report.
    quantity: text("quantity", { mode: "json" }).$type<ClaimQuantity>(),
    // When the claimed happening took place: claims of one event about different days are
    // different propositions and never rival accounts (§6.5). Null before claims carried time.
    timeStart: integer("time_start", { mode: "timestamp_ms" }),
    timePrecision: text("time_precision", { enum: timePrecisions }),
    trustLabel: text("trust_label", { enum: trustLabels }),
    labelChangedAt: integer("label_changed_at", { mode: "timestamp_ms" }),
    assertionCount: integer("assertion_count").notNull().default(0),
    originGroupCount: integer("origin_group_count").notNull().default(0),
    supersededBy: text("superseded_by"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (table) => [
    index("claim_event_idx").on(table.eventId),
    index("claim_label_idx").on(table.trustLabel, table.updatedAt),
  ]
);

export const claimRelationKinds = [
  "contradicts",
  "competes",
  "refines",
] as const;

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
    rationale: text("rationale").notNull(),
    createdAt: createdAt(),
  },
  (table) => [
    primaryKey({ columns: [table.claimId, table.otherClaimId, table.kind] }),
    index("claim_relation_other_idx").on(table.otherClaimId),
  ]
);

export const stances = [
  "asserts",
  "supports",
  "denies",
  "contextualizes",
] as const;
export type Stance = (typeof stances)[number];

export const provenanceStates = ["complete", "partial", "broken"] as const;

export interface RelayHop {
  label: string;
  entityId: string | null;
}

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
    // Denormalized from source so trust queries need no joins.
    originGroup: text("origin_group").notNull(),
    bloc: text("bloc").notNull(),
    actorEntityId: text("actor_entity_id").references(() => entity.id),
    actorLabel: text("actor_label").notNull(),
    // Speaker first, relaying outlet last.
    relayChain: text("relay_chain", { mode: "json" })
      .$type<RelayHop[]>()
      .notNull(),
    stance: text("stance", { enum: stances }).notNull(),
    span: text("span").notNull(),
    spanEnglish: text("span_english"),
    spanLanguage: text("span_language"),
    spanStart: integer("span_start").notNull(),
    spanEnd: integer("span_end").notNull(),
    provenance: text("provenance", { enum: provenanceStates }).notNull(),
    createdAt: createdAt(),
  },
  (table) => [
    uniqueIndex("assertion_unique").on(
      table.claimId,
      table.documentId,
      table.spanStart
    ),
    index("assertion_document_idx").on(table.documentId),
    index("assertion_actor_idx").on(table.actorEntityId, table.createdAt),
  ]
);

// ── Theses ──────────────────────────────────────────────────────────────────

export const thesis = sqliteTable(
  "thesis",
  {
    id: text("id").primaryKey(),
    proposition: text("proposition").notNull(),
    trustLabel: text("trust_label", { enum: trustLabels }),
    labelChangedAt: integer("label_changed_at", { mode: "timestamp_ms" }),
    claimCount: integer("claim_count").notNull().default(0),
    lastEvidenceAt: integer("last_evidence_at", { mode: "timestamp_ms" }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (table) => [index("thesis_evidence_idx").on(table.lastEvidenceAt)]
);

export const thesisRelations = [
  "supports",
  "challenges",
  "contextualizes",
] as const;

export const thesisClaim = sqliteTable(
  "thesis_claim",
  {
    thesisId: text("thesis_id")
      .notNull()
      .references(() => thesis.id),
    claimId: text("claim_id")
      .notNull()
      .references(() => claim.id),
    relation: text("relation", { enum: thesisRelations }).notNull(),
    rationale: text("rationale").notNull(),
    createdAt: createdAt(),
  },
  (table) => [
    primaryKey({ columns: [table.thesisId, table.claimId] }),
    index("thesis_claim_claim_idx").on(table.claimId),
  ]
);

// ── Assessments ─────────────────────────────────────────────────────────────

export const assessmentTargets = ["claim", "thesis"] as const;

export const assessment = sqliteTable(
  "assessment",
  {
    id: text("id").primaryKey(),
    targetType: text("target_type", { enum: assessmentTargets }).notNull(),
    targetId: text("target_id").notNull(),
    version: integer("version").notNull(),
    dimensions: text("dimensions", { mode: "json" }).notNull(),
    incentives: text("incentives", { mode: "json" }).notNull(),
    rationale: text("rationale").notNull(),
    label: text("label", { enum: trustLabels }).notNull(),
    rulesVersion: text("rules_version").notNull(),
    model: text("model").notNull(),
    promptVersion: text("prompt_version").notNull(),
    // The target's updated_at this assessment saw; newer evidence means it is stale.
    basisUpdatedAt: integer("basis_updated_at", {
      mode: "timestamp_ms",
    }).notNull(),
    // Hash of the evidence a claim assessment judged; the same key means nothing to reassess.
    basisKey: text("basis_key"),
    createdAt: createdAt(),
  },
  (table) => [
    uniqueIndex("assessment_version").on(
      table.targetType,
      table.targetId,
      table.version
    ),
  ]
);

// ── Uncertainty and corrections ─────────────────────────────────────────────

export const markerKinds = [
  "ambiguous_event_match",
  "duplicate_suspected",
  "high_impact_single_origin",
  "label_flapping",
  "ambiguous_entity",
  "broken_provenance",
  "stage_failure",
  "refusal",
] as const;

export type MarkerKind = (typeof markerKinds)[number];

export const markerTargets = [
  "event",
  "claim",
  "thesis",
  "entity",
  "document",
] as const;

export type MarkerTarget = (typeof markerTargets)[number];

export const uncertaintyMarker = sqliteTable(
  "uncertainty_marker",
  {
    id: text("id").primaryKey(),
    kind: text("kind", { enum: markerKinds }).notNull(),
    targetType: text("target_type", { enum: markerTargets }).notNull(),
    targetId: text("target_id").notNull(),
    message: text("message").notNull(),
    detail: text("detail", { mode: "json" }),
    status: text("status", { enum: ["open", "resolved", "dismissed"] })
      .notNull()
      .default("open"),
    correctionId: text("correction_id"),
    createdAt: createdAt(),
    resolvedAt: integer("resolved_at", { mode: "timestamp_ms" }),
  },
  (table) => [
    index("marker_status_idx").on(table.status, table.createdAt),
    index("marker_target_idx").on(table.targetType, table.targetId),
  ]
);

export const correctionKinds = [
  "merge_events",
  "split_event",
  "label_override",
  "entity_fix",
  "resolve_marker",
  "dismiss_marker",
] as const;

export const correction = sqliteTable(
  "correction",
  {
    id: text("id").primaryKey(),
    kind: text("kind", { enum: correctionKinds }).notNull(),
    targetType: text("target_type", { enum: markerTargets }).notNull(),
    targetId: text("target_id").notNull(),
    payload: text("payload", { mode: "json" }).notNull(),
    note: text("note"),
    authorId: text("author_id").references(() => user.id, {
      onDelete: "set null",
    }),
    createdAt: createdAt(),
  },
  (table) => [
    index("correction_target_idx").on(table.targetType, table.targetId),
  ]
);

// ── Pipeline bookkeeping ────────────────────────────────────────────────────

export const integrationReceipt = sqliteTable("integration_receipt", {
  // Hash of (event, extraction set, plan version): replays are no-ops.
  id: text("id").primaryKey(),
  eventId: text("event_id").notNull(),
  documentIds: text("document_ids", { mode: "json" })
    .$type<string[]>()
    .notNull(),
  plan: text("plan", { mode: "json" }).notNull(),
  // What must happen after the commit; replayed when a retry finds the receipt.
  effects: text("effects", { mode: "json" })
    .$type<IntegrationEffects>()
    .notNull(),
  effectsAppliedAt: integer("effects_applied_at", { mode: "timestamp_ms" }),
  createdAt: createdAt(),
});

export interface IntegrationEffects {
  touchedClaimIds: string[];
  newDurableClaimIds: string[];
  newClaims: { id: string; proposition: string }[];
  material: boolean;
  // Claims placed in parallel could not be compared, so they stayed new; flagged for review.
  linkErrors: string[] | null;
}

/** One HTTP request of a model call, as AI Gateway answered it. */
export interface LlmAttempt {
  // 0 when no response arrived.
  status: number;
  // AI Gateway's log of this request (`cf-aig-log-id`), null when the call bypassed it.
  logId: string | null;
  // Until the response headers.
  ms: number;
}

export const llmCall = sqliteTable(
  "llm_call",
  {
    id: text("id").primaryKey(),
    stage: text("stage").notNull(),
    model: text("model").notNull(),
    promptVersion: text("prompt_version").notNull(),
    inputHash: text("input_hash").notNull(),
    refId: text("ref_id"),
    inputTokens: integer("input_tokens").notNull(),
    outputTokens: integer("output_tokens").notNull(),
    cacheReadTokens: integer("cache_read_tokens").notNull().default(0),
    cacheWriteTokens: integer("cache_write_tokens").notNull().default(0),
    effort: text("effort"),
    // Visible output length; output tokens beyond it went to thinking.
    outputChars: integer("output_chars").notNull().default(0),
    costUsd: real("cost_usd").notNull(),
    latencyMs: integer("latency_ms").notNull(),
    stopReason: text("stop_reason"),
    error: text("error"),
    // Sent through the Message Batches API, at half the price.
    batch: integer("batch", { mode: "boolean" }).notNull().default(false),
    // Every HTTP attempt, the client's retries included; the last one answered the call.
    attempts: text("attempts", { mode: "json" })
      .$type<LlmAttempt[]>()
      .notNull()
      .default([]),
    createdAt: createdAt(),
  },
  (table) => [index("llm_call_stage_idx").on(table.createdAt, table.stage)]
);
