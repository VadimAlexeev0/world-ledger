import { chunk } from "@world-ledger/db/limits";
import {
  assertion,
  claim,
  correction,
  entity,
  event,
  eventUpdate,
  thesis,
  trustLabels,
  uncertaintyMarker,
} from "@world-ledger/db/schema/ledger";
import { newId } from "@world-ledger/ledger/ids";
import { and, eq, inArray, sql } from "drizzle-orm";
import { z } from "zod";

import type { EntityMergeRequest } from "./ledger/rpc";
import { entityText } from "./process/resolve";
import { createServices } from "./services";
import type { Services } from "./services";
import { refreshTrustSummary } from "./tasks/assess";
import { enqueueTasks } from "./tasks/messages";
import { dateBucket, upsertVectors } from "./vectors";

// Owner corrections (D21): every change is recorded as a correction row, then applied.

export const correctionRequestSchema = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("merge_events"),
    fromEventId: z.string(),
    intoEventId: z.string(),
    note: z.string().nullish(),
    authorId: z.string(),
  }),
  z.object({
    kind: z.literal("split_event"),
    eventId: z.string(),
    claimIds: z.array(z.string()).min(1),
    title: z.string().min(1),
    summary: z.string().min(1),
    note: z.string().nullish(),
    authorId: z.string(),
  }),
  z.object({
    kind: z.literal("label_override"),
    targetType: z.enum(["claim", "thesis"]),
    targetId: z.string(),
    label: z.enum(trustLabels).nullable(),
    note: z.string().nullish(),
    authorId: z.string(),
  }),
  z.object({
    kind: z.literal("entity_fix"),
    entityId: z.string(),
    name: z.string().min(1).nullish(),
    description: z.string().nullish(),
    qid: z
      .string()
      .regex(/^Q\d+$/u)
      .nullish(),
    mergeIntoEntityId: z.string().nullish(),
    note: z.string().nullish(),
    authorId: z.string(),
  }),
]);

export type CorrectionRequest = z.infer<typeof correctionRequestSchema>;

const resolveMarkersFor = (
  { db }: Services,
  targetIds: string[],
  correctionId: string,
  kinds?: (typeof uncertaintyMarker.$inferSelect.kind)[]
) =>
  db
    .update(uncertaintyMarker)
    .set({ status: "resolved", correctionId, resolvedAt: new Date() })
    .where(
      and(
        eq(uncertaintyMarker.status, "open"),
        inArray(uncertaintyMarker.targetId, targetIds),
        kinds ? inArray(uncertaintyMarker.kind, kinds) : undefined
      )
    );

const mergeEvents = async (
  services: Services,
  request: Extract<CorrectionRequest, { kind: "merge_events" }>
) => {
  const { db, env } = services;
  const { fromEventId: from, intoEventId: into } = request;
  if (from === into) {
    throw new Error("An event cannot be merged into itself");
  }
  const rows = await db
    .select({ id: event.id, title: event.title, mergedInto: event.mergedInto })
    .from(event)
    .where(inArray(event.id, [from, into]));
  const source = rows.find((r) => r.id === from);
  const target = rows.find((r) => r.id === into);
  if (!(source && target) || source.mergedInto || target.mergedInto) {
    throw new Error("Both events must exist and not already be merged");
  }
  const id = newId("cor");
  const now = new Date();
  await db.batch([
    db.insert(correction).values({
      id,
      kind: "merge_events",
      targetType: "event",
      targetId: from,
      payload: { into },
      note: request.note ?? null,
      authorId: request.authorId,
    }),
    db.run(sql`update claim set event_id = ${into} where event_id = ${from}`),
    db.run(
      sql`update or ignore event_document set event_id = ${into} where event_id = ${from}`
    ),
    db.run(sql`delete from event_document where event_id = ${from}`),
    db.run(
      sql`update or ignore event_entity set event_id = ${into} where event_id = ${from}`
    ),
    db.run(sql`delete from event_entity where event_id = ${from}`),
    db.run(
      sql`update or ignore event_topic set event_id = ${into} where event_id = ${from}`
    ),
    db.run(sql`delete from event_topic where event_id = ${from}`),
    db.run(
      sql`update event_update set event_id = ${into} where event_id = ${from}`
    ),
    db.run(
      sql`update or ignore event_link set from_event_id = ${into} where from_event_id = ${from}`
    ),
    db.run(
      sql`update or ignore event_link set to_event_id = ${into} where to_event_id = ${from}`
    ),
    db.run(sql`delete from event_link where from_event_id = ${from} or to_event_id = ${from}
      or from_event_id = to_event_id`),
    db
      .update(event)
      .set({ mergedInto: into, updatedAt: now })
      .where(eq(event.id, from)),
    db.run(sql`update event set
      document_count = (select count(distinct document_id) from event_document where event_id = ${into}),
      origin_group_count = (select count(distinct a.origin_group) from assertion a join claim c on c.id = a.claim_id where c.event_id = ${into}),
      last_material_at = ${now.getTime()}, updated_at = ${now.getTime()}
      where id = ${into}`),
    db.insert(eventUpdate).values({
      id: newId("up"),
      eventId: into,
      kind: "merge",
      material: true,
      headline: `Merged with “${source.title}”`,
      detail: { correctionId: id, from },
      claimIds: [],
      documentIds: [],
      createdAt: now,
    }),
  ]);
  await resolveMarkersFor(services, [from, into], id, [
    "duplicate_suspected",
    "ambiguous_event_match",
  ]);
  await refreshTrustSummary(services, into);
  await env.EVENT_INDEX.deleteByIds([from]);
  await env.FEED_HUB.getByName("global").ping();
  return { correctionId: id };
};

// Moves some claims to a new event; their documents and the event's entities are carried along.
const splitEvent = async (
  services: Services,
  request: Extract<CorrectionRequest, { kind: "split_event" }>
) => {
  const { db, env } = services;
  const [current] = await db
    .select()
    .from(event)
    .where(eq(event.id, request.eventId))
    .limit(1);
  if (!current || current.mergedInto) {
    throw new Error("The event must exist and not be merged");
  }
  const owned = await db
    .select({ id: claim.id })
    .from(claim)
    .where(eq(claim.eventId, current.id));
  const moving = new Set(request.claimIds);
  if (
    !request.claimIds.every((id) => owned.some((c) => c.id === id)) ||
    moving.size >= owned.length
  ) {
    throw new Error("Split some, but not all, of the event's own claims");
  }
  const id = newId("cor");
  const newEventId = newId("ev");
  const now = new Date();
  const keep = (statements: { text: string; claimIds: string[] }[]) =>
    statements.filter((s) =>
      s.claimIds.some((claimId) => !moving.has(claimId))
    );
  const recount = (eventId: string) =>
    db.run(sql`update event set
      document_count = (select count(distinct document_id) from event_document where event_id = ${eventId}),
      origin_group_count = (select count(distinct a.origin_group) from assertion a join claim c on c.id = a.claim_id where c.event_id = ${eventId}),
      last_material_at = ${now.getTime()}, updated_at = ${now.getTime()}
      where id = ${eventId}`);
  await db.batch([
    db.insert(correction).values({
      id,
      kind: "split_event",
      targetType: "event",
      targetId: current.id,
      payload: { newEventId, claimIds: request.claimIds },
      note: request.note ?? null,
      authorId: request.authorId,
    }),
    db.insert(event).values({
      id: newEventId,
      title: request.title,
      summary: request.summary,
      type: current.type,
      family: current.family,
      placeName: current.placeName,
      country: current.country,
      region: current.region,
      timeStart: current.timeStart,
      timeEnd: current.timeEnd,
      timePrecision: current.timePrecision,
      impact: current.impact,
      boundaryConfidence: "medium",
    }),
    // Chunked: D1 caps bound parameters per statement.
    ...chunk(request.claimIds).map((part) =>
      db.run(
        sql`update claim set event_id = ${newEventId} where id in (${sql.join(
          part.map((claimId) => sql`${claimId}`),
          sql`, `
        )})`
      )
    ),
    db.run(sql`insert or ignore into event_document
      (event_id, document_id, occurrence_key, match_confidence, integrated_at)
      select ${newEventId}, ed.document_id, ed.occurrence_key, ed.match_confidence, ed.integrated_at
      from event_document ed where ed.event_id = ${current.id}
      and ed.document_id in (select a.document_id from assertion a
        join claim c on c.id = a.claim_id where c.event_id = ${newEventId})`),
    db.run(sql`insert or ignore into event_entity (event_id, entity_id, role)
      select ${newEventId}, entity_id, role from event_entity where event_id = ${current.id}`),
    db.run(sql`insert or ignore into event_topic (event_id, topic_id)
      select ${newEventId}, topic_id from event_topic where event_id = ${current.id}`),
    db
      .update(event)
      .set({
        understanding: current.understanding
          ? {
              ...current.understanding,
              statements: keep(current.understanding.statements),
            }
          : null,
      })
      .where(eq(event.id, current.id)),
    recount(current.id),
    recount(newEventId),
    ...[current.id, newEventId].map((eventId) =>
      db.insert(eventUpdate).values({
        id: newId("up"),
        eventId,
        kind: "split",
        material: true,
        headline:
          eventId === current.id
            ? `Split off “${request.title}”`
            : `Split from “${current.title}”`,
        detail: { correctionId: id, from: current.id, to: newEventId },
        claimIds: request.claimIds,
        documentIds: [],
        createdAt: now,
      })
    ),
  ]);
  await refreshTrustSummary(services, current.id);
  await refreshTrustSummary(services, newEventId);
  await upsertVectors(env.AI, env.EVENT_INDEX, [
    {
      id: newEventId,
      text: `${request.title}\n${request.summary}`,
      metadata: {
        date_bucket: dateBucket(current.timeStart),
        country: current.country ?? "",
        family: current.family,
      },
    },
  ]);
  await env.FEED_HUB.getByName("global").ping();
  return { correctionId: id, eventId: newEventId };
};

type LabelOverrideRequest = Extract<
  CorrectionRequest,
  { kind: "label_override" }
>;

// A thesis label is derived state: setting it never bumps updated_at, which tracks evidence.
const overrideThesisLabel = async (
  services: Services,
  request: LabelOverrideRequest
) => {
  const { db, env } = services;
  const [row] = await db
    .select()
    .from(thesis)
    .where(eq(thesis.id, request.targetId))
    .limit(1);
  if (!row) {
    throw new Error(`Thesis ${request.targetId} does not exist`);
  }
  const id = newId("cor");
  await db.insert(correction).values({
    id,
    kind: "label_override",
    targetType: "thesis",
    targetId: row.id,
    payload: { label: request.label, previous: row.trustLabel },
    note: request.note ?? null,
    authorId: request.authorId,
  });
  if (request.label === null) {
    await db
      .update(thesis)
      .set({ updatedAt: new Date() })
      .where(eq(thesis.id, row.id));
    await enqueueTasks(env.TASK_QUEUE, [
      { kind: "assess_thesis", thesisId: row.id },
    ]);
    return { correctionId: id };
  }
  await db.run(sql`update thesis set trust_label = ${request.label},
    label_changed_at = case when trust_label is ${request.label} then label_changed_at else ${Date.now()} end
    where id = ${row.id}`);
  await env.FEED_HUB.getByName("global").ping();
  return { correctionId: id };
};

const overrideLabel = async (
  services: Services,
  request: LabelOverrideRequest
) => {
  if (request.targetType === "thesis") {
    return overrideThesisLabel(services, request);
  }
  const { db, env } = services;
  const [row] = await db
    .select()
    .from(claim)
    .where(eq(claim.id, request.targetId))
    .limit(1);
  if (!row) {
    throw new Error(`Claim ${request.targetId} does not exist`);
  }
  const id = newId("cor");
  await db.insert(correction).values({
    id,
    kind: "label_override",
    targetType: "claim",
    targetId: row.id,
    payload: { label: request.label, previous: row.trustLabel },
    note: request.note ?? null,
    authorId: request.authorId,
  });
  if (request.label === null) {
    // Clearing an override hands the label back to the rules on the next assessment.
    await db
      .update(claim)
      .set({ updatedAt: new Date() })
      .where(eq(claim.id, row.id));
    await enqueueTasks(env.TASK_QUEUE, [
      { kind: "assess_claims", eventId: row.eventId, claimIds: [row.id] },
    ]);
    return { correctionId: id };
  }
  const now = new Date();
  if (row.trustLabel !== request.label) {
    await db.batch([
      db
        .update(claim)
        .set({ trustLabel: request.label, labelChangedAt: now })
        .where(eq(claim.id, row.id)),
      db.insert(eventUpdate).values({
        id: newId("up"),
        eventId: row.eventId,
        kind: "correction",
        material: true,
        headline: `Corrected to ${request.label}: ${row.proposition}`,
        detail: {
          correctionId: id,
          claimId: row.id,
          from: row.trustLabel,
          to: request.label,
        },
        claimIds: [row.id],
        documentIds: [],
        createdAt: now,
      }),
      db
        .update(event)
        .set({ lastMaterialAt: now })
        .where(eq(event.id, row.eventId)),
    ]);
    await refreshTrustSummary(services, row.eventId);
    await env.FEED_HUB.getByName("global").ping();
  }
  await resolveMarkersFor(services, [row.id], id, [
    "label_flapping",
    "high_impact_single_origin",
  ]);
  return { correctionId: id };
};

const fixEntity = async (
  services: Services,
  request: Extract<CorrectionRequest, { kind: "entity_fix" }>
) => {
  const { db, env } = services;
  const [row] = await db
    .select()
    .from(entity)
    .where(eq(entity.id, request.entityId))
    .limit(1);
  if (!row) {
    throw new Error(`Entity ${request.entityId} does not exist`);
  }
  const into = request.mergeIntoEntityId;
  if (into) {
    // Merges run in the entity registry, so no mention is linked to the entity as it goes.
    return env.ENTITY_REGISTRY.getByName("ledger").merge({
      entityId: row.id,
      intoId: into,
      note: request.note ?? null,
      authorId: request.authorId,
    });
  }
  const id = newId("cor");
  const record = db.insert(correction).values({
    id,
    kind: "entity_fix",
    targetType: "entity",
    targetId: row.id,
    payload: {
      name: request.name,
      description: request.description,
      qid: request.qid,
      previous: { name: row.name, description: row.description, qid: row.qid },
    },
    note: request.note ?? null,
    authorId: request.authorId,
  });

  const name = request.name ?? row.name;
  const description =
    request.description === undefined ? row.description : request.description;
  await db.batch([
    record,
    db
      .update(entity)
      .set({
        name,
        description,
        qid: request.qid === undefined ? row.qid : request.qid,
      })
      .where(eq(entity.id, row.id)),
  ]);
  await upsertVectors(env.AI, env.ENTITY_INDEX, [
    {
      id: row.id,
      text: entityText(name, row.type, description),
      metadata: { kind: row.type },
    },
  ]);
  await resolveMarkersFor(services, [row.id], id, ["ambiguous_entity"]);
  return { correctionId: id };
};

/**
 * Folds one entity into another: its names, mentions, roles and assertions move to the survivor,
 * and the claims whose speakers changed are assessed again, since independent sources are counted
 * by speaker (§5.2). Run by the entity registry; authorId is null for the automatic dedupe.
 */
export const mergeEntity = async (
  services: Services,
  request: EntityMergeRequest
): Promise<{ correctionId: string }> => {
  const { db, env } = services;
  const { entityId, intoId } = request;
  if (entityId === intoId) {
    throw new Error("An entity cannot be merged into itself");
  }
  const rows = await db
    .select()
    .from(entity)
    .where(inArray(entity.id, [entityId, intoId]));
  const row = rows.find((r) => r.id === entityId);
  const target = rows.find((r) => r.id === intoId);
  if (!(row && target)) {
    throw new Error(`Entity ${entityId} or ${intoId} does not exist`);
  }
  const affected = await db
    .selectDistinct({ claimId: claim.id, eventId: claim.eventId })
    .from(assertion)
    .innerJoin(claim, eq(claim.id, assertion.claimId))
    .where(eq(assertion.actorEntityId, entityId));
  const id = newId("cor");
  await db.batch([
    db.insert(correction).values({
      id,
      kind: "entity_fix",
      targetType: "entity",
      targetId: row.id,
      payload: {
        mergeInto: intoId,
        previous: {
          name: row.name,
          description: row.description,
          qid: row.qid,
        },
      },
      note: request.note,
      authorId: request.authorId,
    }),
    db.run(
      sql`update or ignore entity_alias set entity_id = ${intoId} where entity_id = ${row.id}`
    ),
    db.run(sql`delete from entity_alias where entity_id = ${row.id}`),
    db.run(
      sql`update mention set entity_id = ${intoId} where entity_id = ${row.id}`
    ),
    db.run(
      sql`update or ignore event_entity set entity_id = ${intoId} where entity_id = ${row.id}`
    ),
    db.run(sql`delete from event_entity where entity_id = ${row.id}`),
    db.run(
      sql`update assertion set actor_entity_id = ${intoId} where actor_entity_id = ${row.id}`
    ),
    // The survivor takes the merged entity's Wikidata ID when it had none.
    ...(row.qid && !target.qid
      ? [
          db.update(entity).set({ qid: null }).where(eq(entity.id, row.id)),
          db
            .update(entity)
            .set({ qid: row.qid, updatedAt: new Date() })
            .where(eq(entity.id, intoId)),
        ]
      : []),
    db.delete(entity).where(eq(entity.id, row.id)),
  ]);
  await env.ENTITY_INDEX.deleteByIds([row.id]);
  await resolveMarkersFor(services, [row.id, intoId], id, ["ambiguous_entity"]);
  const byEvent = new Map<string, string[]>();
  for (const a of affected) {
    byEvent.set(a.eventId, [...(byEvent.get(a.eventId) ?? []), a.claimId]);
  }
  await enqueueTasks(
    env.TASK_QUEUE,
    [...byEvent].map(([eventId, claimIds]) => ({
      kind: "assess_claims" as const,
      eventId,
      claimIds,
    }))
  );
  return { correctionId: id };
};

/** Merge and split, run by the event's EventIntegrator so they never race its integration. */
export const applyEventCorrection = (services: Services, raw: unknown) => {
  const request = correctionRequestSchema.parse(raw);
  if (request.kind === "merge_events") {
    return mergeEvents(services, request);
  }
  if (request.kind === "split_event") {
    return splitEvent(services, request);
  }
  throw new Error(`${request.kind} is not an event correction`);
};

/** Routes a correction to the writer that owns its target. */
export const applyCorrection = (env: Env, raw: unknown) => {
  const request = correctionRequestSchema.parse(raw);
  if (request.kind === "merge_events") {
    return env.INTEGRATOR.getByName(request.fromEventId).correct(request);
  }
  if (request.kind === "split_event") {
    return env.INTEGRATOR.getByName(request.eventId).correct(request);
  }
  const services = createServices(env);
  if (request.kind === "label_override") {
    return overrideLabel(services, request);
  }
  return fixEntity(services, request);
};
