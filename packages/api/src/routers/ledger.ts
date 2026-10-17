import { ORPCError } from "@orpc/server";
import { document, source } from "@world-ledger/db/schema/ingest";
import {
  assessment,
  assertion,
  claim,
  claimRelation,
  entity,
  entityAlias,
  event,
  eventEntity,
  eventLink,
  eventTopic,
  eventUpdate,
  thesis,
  thesisClaim,
  topic,
  trustLabels,
  uncertaintyMarker,
} from "@world-ledger/db/schema/ledger";
import { nameKey } from "@world-ledger/ledger/keys";
import { families, taxonomy } from "@world-ledger/ledger/taxonomy";
import {
  and,
  desc,
  eq,
  exists,
  inArray,
  isNull,
  like,
  lt,
  or,
  sql,
} from "drizzle-orm";
import type { SQL } from "drizzle-orm";
import { z } from "zod";

import type { Context } from "../context";
import { protectedProcedure } from "../index";

type Db = Context["db"];

const PAGE = 30;
const DOSSIER_LIMIT = 50;
const SEARCH_LIMIT = 8;

// Cursor over (time, id) so the stream pages stably while new updates arrive.
const encodeCursor = (at: Date, id: string) => `${at.getTime()}_${id}`;
const decodeCursor = (cursor: string) => {
  const [time, ...rest] = cursor.split("_");
  return { at: new Date(Number(time)), id: rest.join("_") };
};

const eventCard = {
  id: event.id,
  title: event.title,
  summary: event.summary,
  type: event.type,
  family: event.family,
  placeName: event.placeName,
  country: event.country,
  timeStart: event.timeStart,
  timePrecision: event.timePrecision,
  impact: event.impact,
  boundaryConfidence: event.boundaryConfidence,
  trustSummary: event.trustSummary,
  documentCount: event.documentCount,
  originGroupCount: event.originGroupCount,
  lastMaterialAt: event.lastMaterialAt,
  mergedInto: event.mergedInto,
};

const streamInput = z.object({
  cursor: z.string().nullish(),
  family: z.enum(families as [string, ...string[]]).nullish(),
  country: z.string().length(2).nullish(),
  topicId: z.string().nullish(),
  entityId: z.string().nullish(),
  label: z.enum(trustLabels).nullish(),
});

const loadClaims = (db: Db, eventIds: string[]) => {
  if (eventIds.length === 0) {
    return [];
  }
  return db
    .select()
    .from(claim)
    .where(and(inArray(claim.eventId, eventIds), isNull(claim.supersededBy)))
    .orderBy(desc(claim.assertionCount));
};

const loadAssertions = (db: Db, claimIds: string[]) => {
  if (claimIds.length === 0) {
    return [];
  }
  return db
    .select({
      id: assertion.id,
      claimId: assertion.claimId,
      stance: assertion.stance,
      actorLabel: assertion.actorLabel,
      actorEntityId: assertion.actorEntityId,
      relayChain: assertion.relayChain,
      span: assertion.span,
      spanEnglish: assertion.spanEnglish,
      spanLanguage: assertion.spanLanguage,
      provenance: assertion.provenance,
      originGroup: assertion.originGroup,
      bloc: assertion.bloc,
      createdAt: assertion.createdAt,
      documentId: document.id,
      documentUrl: document.url,
      documentTitle: document.title,
      publishedAt: document.publishedAt,
      sourceId: source.id,
      sourceName: source.name,
      sourceKind: source.kind,
    })
    .from(assertion)
    .innerJoin(document, eq(document.id, assertion.documentId))
    .innerJoin(source, eq(source.id, assertion.sourceId))
    .where(inArray(assertion.claimId, claimIds))
    .orderBy(assertion.createdAt);
};

const loadRelations = (db: Db, claimIds: string[]) => {
  if (claimIds.length === 0) {
    return [];
  }
  return db
    .select()
    .from(claimRelation)
    .where(
      or(
        inArray(claimRelation.claimId, claimIds),
        inArray(claimRelation.otherClaimId, claimIds)
      )
    );
};

const openMarkers = (db: Db, targetIds: string[]) =>
  targetIds.length === 0
    ? Promise.resolve([])
    : db
        .select()
        .from(uncertaintyMarker)
        .where(
          and(
            eq(uncertaintyMarker.status, "open"),
            inArray(uncertaintyMarker.targetId, targetIds)
          )
        );

export const ledgerRouter = {
  meta: protectedProcedure.handler(() => ({
    families: families.map((family) => ({
      id: family,
      label: taxonomy[family].label,
    })),
    trustLabels,
  })),

  stream: protectedProcedure
    .input(streamInput)
    .handler(async ({ context: { db }, input }) => {
      const conditions: SQL[] = [eq(eventUpdate.material, true)];
      if (input.cursor) {
        const { at, id } = decodeCursor(input.cursor);
        const before = or(
          lt(eventUpdate.createdAt, at),
          and(eq(eventUpdate.createdAt, at), lt(eventUpdate.id, id))
        );
        if (before) {
          conditions.push(before);
        }
      }
      if (input.family) {
        conditions.push(eq(event.family, input.family));
      }
      if (input.country) {
        conditions.push(eq(event.country, input.country.toUpperCase()));
      }
      if (input.topicId) {
        conditions.push(
          exists(
            db
              .select({ one: sql`1` })
              .from(eventTopic)
              .where(
                and(
                  eq(eventTopic.eventId, event.id),
                  eq(eventTopic.topicId, input.topicId)
                )
              )
          )
        );
      }
      if (input.entityId) {
        conditions.push(
          exists(
            db
              .select({ one: sql`1` })
              .from(eventEntity)
              .where(
                and(
                  eq(eventEntity.eventId, event.id),
                  eq(eventEntity.entityId, input.entityId)
                )
              )
          )
        );
      }
      if (input.label) {
        conditions.push(
          exists(
            db
              .select({ one: sql`1` })
              .from(claim)
              .where(
                and(
                  eq(claim.eventId, event.id),
                  eq(claim.trustLabel, input.label)
                )
              )
          )
        );
      }
      const rows = await db
        .select({
          update: {
            id: eventUpdate.id,
            kind: eventUpdate.kind,
            headline: eventUpdate.headline,
            createdAt: eventUpdate.createdAt,
          },
          event: eventCard,
        })
        .from(eventUpdate)
        .innerJoin(event, eq(event.id, eventUpdate.eventId))
        .where(and(...conditions))
        .orderBy(desc(eventUpdate.createdAt), desc(eventUpdate.id))
        .limit(PAGE + 1);
      const page = rows.slice(0, PAGE);
      const last = page.at(-1);
      return {
        items: page,
        nextCursor:
          rows.length > PAGE && last
            ? encodeCursor(last.update.createdAt, last.update.id)
            : null,
      };
    }),

  event: protectedProcedure
    .input(z.object({ id: z.string() }))
    .handler(async ({ context: { db }, input }) => {
      const [row] = await db
        .select()
        .from(event)
        .where(eq(event.id, input.id))
        .limit(1);
      if (!row) {
        throw new ORPCError("NOT_FOUND");
      }
      const merged = await db
        .select(eventCard)
        .from(event)
        .where(eq(event.mergedInto, row.id));
      const eventIds = [row.id, ...merged.map((m) => m.id)];
      const claims = await loadClaims(db, eventIds);
      const claimIds = claims.map((c) => c.id);
      const [assertions, relations, links, updates, entities, topics, markers] =
        await Promise.all([
          loadAssertions(db, claimIds),
          loadRelations(db, claimIds),
          db
            .select({
              id: eventLink.id,
              fromEventId: eventLink.fromEventId,
              toEventId: eventLink.toEventId,
              type: eventLink.type,
              rationale: eventLink.rationale,
              confidence: eventLink.confidence,
            })
            .from(eventLink)
            .where(
              or(
                inArray(eventLink.fromEventId, eventIds),
                inArray(eventLink.toEventId, eventIds)
              )
            ),
          db
            .select()
            .from(eventUpdate)
            .where(inArray(eventUpdate.eventId, eventIds))
            .orderBy(desc(eventUpdate.createdAt)),
          db
            .select({
              id: entity.id,
              name: entity.name,
              type: entity.type,
              role: eventEntity.role,
              qid: entity.qid,
            })
            .from(eventEntity)
            .innerJoin(entity, eq(entity.id, eventEntity.entityId))
            .where(inArray(eventEntity.eventId, eventIds)),
          db
            .select({ id: topic.id, slug: topic.slug, name: topic.name })
            .from(eventTopic)
            .innerJoin(topic, eq(topic.id, eventTopic.topicId))
            .where(eq(eventTopic.eventId, row.id)),
          openMarkers(db, [...eventIds, ...claimIds]),
        ]);
      const linkedIds = [
        ...new Set(links.flatMap((l) => [l.fromEventId, l.toEventId])),
      ].filter((id) => !eventIds.includes(id));
      const linkedEvents =
        linkedIds.length > 0
          ? await db
              .select(eventCard)
              .from(event)
              .where(inArray(event.id, linkedIds))
          : [];
      return {
        event: row,
        merged,
        claims,
        assertions,
        relations,
        links,
        linkedEvents,
        updates,
        entities,
        topics,
        markers,
      };
    }),

  claim: protectedProcedure
    .input(z.object({ id: z.string() }))
    .handler(async ({ context: { db }, input }) => {
      const [row] = await db
        .select()
        .from(claim)
        .where(eq(claim.id, input.id))
        .limit(1);
      if (!row) {
        throw new ORPCError("NOT_FOUND");
      }
      const [[eventRow], assertions, relations, assessments, theses, markers] =
        await Promise.all([
          db.select(eventCard).from(event).where(eq(event.id, row.eventId)),
          loadAssertions(db, [row.id]),
          loadRelations(db, [row.id]),
          db
            .select()
            .from(assessment)
            .where(
              and(
                eq(assessment.targetType, "claim"),
                eq(assessment.targetId, row.id)
              )
            )
            .orderBy(desc(assessment.version)),
          db
            .select({
              id: thesis.id,
              proposition: thesis.proposition,
              trustLabel: thesis.trustLabel,
              relation: thesisClaim.relation,
              rationale: thesisClaim.rationale,
            })
            .from(thesisClaim)
            .innerJoin(thesis, eq(thesis.id, thesisClaim.thesisId))
            .where(eq(thesisClaim.claimId, row.id)),
          openMarkers(db, [row.id]),
        ]);
      const otherIds = relations.map((r) =>
        r.claimId === row.id ? r.otherClaimId : r.claimId
      );
      const related =
        otherIds.length > 0
          ? await db
              .select({
                id: claim.id,
                proposition: claim.proposition,
                trustLabel: claim.trustLabel,
              })
              .from(claim)
              .where(inArray(claim.id, otherIds))
          : [];
      return {
        claim: row,
        event: eventRow ?? null,
        assertions,
        relations,
        related,
        assessments,
        theses,
        markers,
      };
    }),

  theses: protectedProcedure
    .input(z.object({ cursor: z.string().nullish() }))
    .handler(async ({ context: { db }, input }) => {
      const rows = await db
        .select()
        .from(thesis)
        .where(input.cursor ? lt(thesis.id, input.cursor) : undefined)
        .orderBy(desc(thesis.lastEvidenceAt), desc(thesis.id))
        .limit(PAGE + 1);
      const page = rows.slice(0, PAGE);
      return {
        items: page,
        nextCursor: rows.length > PAGE ? (page.at(-1)?.id ?? null) : null,
      };
    }),

  thesis: protectedProcedure
    .input(z.object({ id: z.string() }))
    .handler(async ({ context: { db }, input }) => {
      const [row] = await db
        .select()
        .from(thesis)
        .where(eq(thesis.id, input.id))
        .limit(1);
      if (!row) {
        throw new ORPCError("NOT_FOUND");
      }
      const [evidence, assessments] = await Promise.all([
        db
          .select({
            claimId: claim.id,
            proposition: claim.proposition,
            trustLabel: claim.trustLabel,
            relation: thesisClaim.relation,
            rationale: thesisClaim.rationale,
            linkedAt: thesisClaim.createdAt,
            eventId: event.id,
            eventTitle: event.title,
            eventTime: event.timeStart,
          })
          .from(thesisClaim)
          .innerJoin(claim, eq(claim.id, thesisClaim.claimId))
          .innerJoin(event, eq(event.id, claim.eventId))
          .where(eq(thesisClaim.thesisId, row.id))
          .orderBy(desc(thesisClaim.createdAt)),
        db
          .select()
          .from(assessment)
          .where(
            and(
              eq(assessment.targetType, "thesis"),
              eq(assessment.targetId, row.id)
            )
          )
          .orderBy(desc(assessment.version)),
      ]);
      return { thesis: row, evidence, assessments };
    }),

  entity: protectedProcedure
    .input(z.object({ id: z.string() }))
    .handler(async ({ context: { db }, input }) => {
      const [row] = await db
        .select()
        .from(entity)
        .where(eq(entity.id, input.id))
        .limit(1);
      if (!row) {
        throw new ORPCError("NOT_FOUND");
      }
      const [aliases, events, statements] = await Promise.all([
        db
          .selectDistinct({ alias: entityAlias.alias })
          .from(entityAlias)
          .where(eq(entityAlias.entityId, row.id)),
        db
          .select({ ...eventCard, role: eventEntity.role })
          .from(eventEntity)
          .innerJoin(event, eq(event.id, eventEntity.eventId))
          .where(eq(eventEntity.entityId, row.id))
          .orderBy(desc(event.timeStart))
          .limit(DOSSIER_LIMIT),
        db
          .select({
            claimId: claim.id,
            proposition: claim.proposition,
            trustLabel: claim.trustLabel,
            stance: assertion.stance,
            span: assertion.span,
            spanEnglish: assertion.spanEnglish,
            sourceName: source.name,
            eventId: claim.eventId,
            at: assertion.createdAt,
          })
          .from(assertion)
          .innerJoin(claim, eq(claim.id, assertion.claimId))
          .innerJoin(source, eq(source.id, assertion.sourceId))
          .where(eq(assertion.actorEntityId, row.id))
          .orderBy(desc(assertion.createdAt))
          .limit(DOSSIER_LIMIT),
      ]);
      const eventIds = events.map((e) => e.id);
      const theses =
        eventIds.length > 0
          ? await db
              .selectDistinct({
                id: thesis.id,
                proposition: thesis.proposition,
                trustLabel: thesis.trustLabel,
              })
              .from(thesisClaim)
              .innerJoin(thesis, eq(thesis.id, thesisClaim.thesisId))
              .innerJoin(claim, eq(claim.id, thesisClaim.claimId))
              .where(inArray(claim.eventId, eventIds))
              .limit(DOSSIER_LIMIT)
          : [];
      return {
        entity: row,
        aliases: aliases.map((a) => a.alias),
        events,
        statements,
        theses,
      };
    }),

  topics: protectedProcedure.handler(({ context: { db } }) =>
    db
      .select({
        id: topic.id,
        slug: topic.slug,
        name: topic.name,
        events: sql<number>`count(${eventTopic.eventId})`,
        lastMaterialAt: sql<number | null>`max(${event.lastMaterialAt})`,
      })
      .from(topic)
      .leftJoin(eventTopic, eq(eventTopic.topicId, topic.id))
      .leftJoin(event, eq(event.id, eventTopic.eventId))
      .groupBy(topic.id)
      .orderBy(desc(sql`max(${event.lastMaterialAt})`))
  ),

  topic: protectedProcedure
    .input(z.object({ slug: z.string() }))
    .handler(async ({ context: { db }, input }) => {
      const [row] = await db
        .select()
        .from(topic)
        .where(eq(topic.slug, input.slug))
        .limit(1);
      if (!row) {
        throw new ORPCError("NOT_FOUND");
      }
      const events = await db
        .select(eventCard)
        .from(eventTopic)
        .innerJoin(event, eq(event.id, eventTopic.eventId))
        .where(and(eq(eventTopic.topicId, row.id), isNull(event.mergedInto)))
        .orderBy(desc(event.timeStart))
        .limit(DOSSIER_LIMIT * 2);
      return { topic: row, events };
    }),

  search: protectedProcedure
    .input(z.object({ q: z.string().min(2).max(100) }))
    .handler(async ({ context: { db }, input }) => {
      const key = nameKey(input.q);
      const pattern = `%${input.q.replaceAll("%", "")}%`;
      const [entities, events, theses] = await Promise.all([
        db
          .selectDistinct({
            id: entity.id,
            name: entity.name,
            type: entity.type,
            description: entity.description,
          })
          .from(entityAlias)
          .innerJoin(entity, eq(entity.id, entityAlias.entityId))
          .where(like(entityAlias.aliasKey, `${key}%`))
          .limit(SEARCH_LIMIT),
        db
          .select(eventCard)
          .from(event)
          .where(and(like(event.title, pattern), isNull(event.mergedInto)))
          .orderBy(desc(event.timeStart))
          .limit(SEARCH_LIMIT),
        db
          .select({
            id: thesis.id,
            proposition: thesis.proposition,
            trustLabel: thesis.trustLabel,
          })
          .from(thesis)
          .where(like(thesis.proposition, pattern))
          .limit(SEARCH_LIMIT),
      ]);
      return { entities, events, theses };
    }),
};
