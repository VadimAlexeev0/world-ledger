import { ORPCError } from "@orpc/server";
import { labelOverrideFor } from "@world-ledger/db/label-override";
import { IN_LIST_CHUNK, chunk } from "@world-ledger/db/limits";
import { document, source } from "@world-ledger/db/schema/ingest";
import {
  assessment,
  assertion,
  claim,
  claimRelation,
  entity,
  entityAlias,
  event,
  eventDocument,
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
import { isLiveProcessing } from "@world-ledger/db/settings";
import { families, taxonomy } from "@world-ledger/ledger/taxonomy";
import {
  and,
  asc,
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
type MarkerTarget = (typeof uncertaintyMarker.$inferSelect)["targetType"];

// D1 caps bound parameters per statement, so id lists are queried in chunks.
const inChunks = async <T>(
  ids: string[],
  query: (part: string[]) => Promise<T[]>,
  size = IN_LIST_CHUNK
): Promise<T[]> => {
  const parts = await Promise.all(chunk(ids, size).map(query));
  return parts.flat();
};

const PAGE = 30;
const DOSSIER_LIMIT = 50;
const SEARCH_LIMIT = 8;

// Cursor over (time, id) so the stream pages stably while new updates arrive.
const encodeCursor = (at: Date, id: string) => `${at.getTime()}_${id}`;
const decodeCursor = (cursor: string) => {
  const [time, ...rest] = cursor.split("_");
  return { at: new Date(Number(time)), id: rest.join("_") };
};

// The blocs whose outlets reported an event: how widely it is covered, at a glance.
// Raw names: drizzle drops table qualifiers inside a single-table select.
const reportingBlocs = sql`(
  select group_concat(distinct s.bloc)
  from event_document ed
  join document d on d.id = ed.document_id
  join source s on s.id = d.source_id
  where ed.event_id = "event"."id"
)`.mapWith((value: unknown): string[] =>
  typeof value === "string" && value ? value.split(",") : []
);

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
  background: event.background,
  scheduled: event.scheduled,
  blocs: reportingBlocs,
};

const BRIEFING_LIMIT = 5;
const BRIEFING_WINDOW_MS = 24 * 60 * 60 * 1000;
const TOPIC_ENTITIES = 12;
// Impact weighted by breadth of coverage: a high-impact event reported across blocs leads a
// critical one resting on a single outlet, which still leads routine news.
const MAX_COUNTED_ORIGINS = 8;
const briefingScore = sql`(case ${event.impact} when 'critical' then 4 when 'high' then 3 when 'medium' then 2 else 1 end) * (1 + min(${event.originGroupCount}, ${MAX_COUNTED_ORIGINS}) / 2.0)`;

const COMING_UP_LIMIT = 20;
const DAY_MS = 24 * 60 * 60 * 1000;
// A happening stays in Coming up until news of it arrives or the period it is dated to is out:
// the day, or the whole week, month or year when that is all the reports say.
const dueSince = (
  now: number
) => sql`${event.timeStart} >= ${now} - case ${event.timePrecision}
  when 'week' then ${7 * DAY_MS}
  when 'month' then ${31 * DAY_MS}
  when 'year' then ${366 * DAY_MS}
  else ${DAY_MS} end`;

const filterInput = z.object({
  family: z.enum(families as [string, ...string[]]).nullish(),
  country: z.string().length(2).nullish(),
  topicId: z.string().nullish(),
  entityId: z.string().nullish(),
  label: z.enum(trustLabels).nullish(),
});

const streamInput = filterInput.extend({ cursor: z.string().nullish() });

// The reader's filters, as conditions on the event table.
const eventFilters = (db: Db, input: z.infer<typeof filterInput>): SQL[] => {
  const conditions: SQL[] = [];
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
            and(eq(claim.eventId, event.id), eq(claim.trustLabel, input.label))
          )
      )
    );
  }
  return conditions;
};

const loadClaims = async (db: Db, eventIds: string[]) => {
  const rows = await inChunks(eventIds, (part) =>
    db
      .select()
      .from(claim)
      .where(and(inArray(claim.eventId, part), isNull(claim.supersededBy)))
  );
  // What reports led with comes first, then what is most widely asserted.
  return rows.toSorted(
    (a, b) =>
      Number(b.central) - Number(a.central) ||
      b.assertionCount - a.assertionCount
  );
};

const loadAssertions = async (db: Db, claimIds: string[]) => {
  const rows = await inChunks(claimIds, (part) =>
    db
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
      .where(inArray(assertion.claimId, part))
  );
  return rows.toSorted((a, b) => a.createdAt.getTime() - b.createdAt.getTime());
};

const loadRelations = async (db: Db, claimIds: string[]) => {
  const rows = await inChunks(
    claimIds,
    (part) =>
      db
        .select()
        .from(claimRelation)
        .where(
          or(
            inArray(claimRelation.claimId, part),
            inArray(claimRelation.otherClaimId, part)
          )
        ),
    // Each id is bound twice.
    IN_LIST_CHUNK / 2
  );
  // A relation between two loaded claims comes back from both sides.
  const unique = new Map(
    rows.map((row) => [`${row.claimId}|${row.otherClaimId}|${row.kind}`, row])
  );
  return [...unique.values()];
};

const openMarkers = (db: Db, targetType: MarkerTarget, targetIds: string[]) =>
  inChunks(targetIds, (part) =>
    db
      .select()
      .from(uncertaintyMarker)
      .where(
        and(
          eq(uncertaintyMarker.status, "open"),
          eq(uncertaintyMarker.targetType, targetType),
          inArray(uncertaintyMarker.targetId, part)
        )
      )
  );

export const ledgerRouter = {
  // Whether the pipeline processes what it captures, so an empty stream can say why.
  status: protectedProcedure.handler(async ({ context: { db } }) => ({
    live: await isLiveProcessing(db),
  })),

  meta: protectedProcedure.handler(() => ({
    families: families.map((family) => ({
      id: family,
      label: taxonomy[family].label,
    })),
    // "conflict.ground" → its description, for readable event kickers.
    types: Object.fromEntries(
      families.flatMap((family) =>
        Object.entries(taxonomy[family].types).map(([type, description]) => [
          `${family}.${type}`,
          description,
        ])
      )
    ) as Record<string, string>,
    trustLabels,
  })),

  // The day's most significant developing events: impact first, then how widely they are reported.
  // The window ends at the newest material update, so a paused pipeline still shows its last day.
  briefing: protectedProcedure.handler(async ({ context: { db } }) => {
    const [newest] = await db
      .select({ at: sql<number | null>`max(${event.lastMaterialAt})` })
      .from(event);
    if (!newest?.at) {
      return [];
    }
    const since = new Date(newest.at - BRIEFING_WINDOW_MS);
    const events = await db
      .select(eventCard)
      .from(event)
      .where(
        and(
          isNull(event.mergedInto),
          sql`${event.lastMaterialAt} >= ${since.getTime()}`
        )
      )
      .orderBy(desc(briefingScore), desc(event.lastMaterialAt))
      .limit(BRIEFING_LIMIT);
    const updates =
      events.length > 0
        ? await db
            .select({
              eventId: eventUpdate.eventId,
              kind: eventUpdate.kind,
              headline: eventUpdate.headline,
              createdAt: eventUpdate.createdAt,
            })
            .from(eventUpdate)
            .where(
              and(
                eq(eventUpdate.material, true),
                inArray(
                  eventUpdate.eventId,
                  events.map((e) => e.id)
                )
              )
            )
            .orderBy(desc(eventUpdate.createdAt))
        : [];
    return events.map((e) => {
      const own = updates.filter((u) => u.eventId === e.id);
      // A development leads; a label change only when nothing else moved.
      const lead = own.find((u) => u.kind !== "assessment") ?? own[0];
      return { event: e, latest: lead ?? null, updates: own.length };
    });
  }),

  stream: protectedProcedure
    .input(streamInput)
    .handler(async ({ context: { db }, input }) => {
      const conditions: SQL[] = [
        eq(eventUpdate.material, true),
        ...eventFilters(db, input),
      ];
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

  // Happenings reported as planned or expected and not yet reported as begun, soonest first.
  comingUp: protectedProcedure
    .input(filterInput)
    .handler(({ context: { db }, input }) =>
      db
        .select(eventCard)
        .from(event)
        .where(
          and(
            eq(event.scheduled, true),
            isNull(event.mergedInto),
            dueSince(Date.now()),
            ...eventFilters(db, input)
          )
        )
        .orderBy(asc(event.timeStart), desc(event.originGroupCount))
        .limit(COMING_UP_LIMIT)
    ),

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
      // The same set as a subquery: an event can absorb any number of merges.
      const eventIdsQuery = db
        .select({ id: event.id })
        .from(event)
        .where(or(eq(event.id, row.id), eq(event.mergedInto, row.id)));
      const claims = await loadClaims(db, eventIds);
      const claimIds = claims.map((c) => c.id);
      const [
        assertions,
        relations,
        links,
        updates,
        entities,
        topics,
        eventMarkers,
        claimMarkers,
      ] = await Promise.all([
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
              inArray(eventLink.fromEventId, eventIdsQuery),
              inArray(eventLink.toEventId, eventIdsQuery)
            )
          ),
        db
          .select()
          .from(eventUpdate)
          .where(inArray(eventUpdate.eventId, eventIdsQuery))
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
          .where(inArray(eventEntity.eventId, eventIdsQuery)),
        db
          .select({ id: topic.id, slug: topic.slug, name: topic.name })
          .from(eventTopic)
          .innerJoin(topic, eq(topic.id, eventTopic.topicId))
          .where(eq(eventTopic.eventId, row.id)),
        openMarkers(db, "event", eventIds),
        openMarkers(db, "claim", claimIds),
      ]);
      const reports = await db
        .selectDistinct({
          documentId: document.id,
          url: document.url,
          title: document.title,
          publishedAt: document.publishedAt,
          sourceId: source.id,
          sourceName: source.name,
          kind: source.kind,
          bloc: source.bloc,
          originGroup: source.originGroup,
          country: source.country,
          language: source.language,
        })
        .from(eventDocument)
        .innerJoin(document, eq(document.id, eventDocument.documentId))
        .innerJoin(source, eq(source.id, document.sourceId))
        .where(inArray(eventDocument.eventId, eventIdsQuery))
        .orderBy(desc(document.publishedAt));
      const linkedIds = [
        ...new Set(links.flatMap((l) => [l.fromEventId, l.toEventId])),
      ].filter((id) => !eventIds.includes(id));
      const linkedEvents = await inChunks(linkedIds, (part) =>
        db.select(eventCard).from(event).where(inArray(event.id, part))
      );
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
        reports,
        markers: [...eventMarkers, ...claimMarkers],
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
      const [
        [eventRow],
        assertions,
        relations,
        assessments,
        theses,
        markers,
        override,
      ] = await Promise.all([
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
        openMarkers(db, "claim", [row.id]),
        labelOverrideFor(db, "claim", row.id),
      ]);
      const otherIds = relations.map((r) =>
        r.claimId === row.id ? r.otherClaimId : r.claimId
      );
      const related = await inChunks(otherIds, (part) =>
        db
          .select({
            id: claim.id,
            proposition: claim.proposition,
            trustLabel: claim.trustLabel,
          })
          .from(claim)
          .where(inArray(claim.id, part))
      );
      return {
        claim: row,
        event: eventRow ?? null,
        assertions,
        relations,
        related,
        assessments,
        theses,
        markers,
        // The owner's label, which the rules no longer change, or null.
        override,
      };
    }),

  theses: protectedProcedure
    .input(z.object({ cursor: z.string().nullish() }))
    .handler(async ({ context: { db }, input }) => {
      // Theses without evidence sort last; the cursor follows the same (evidence time, id) order.
      const evidenceAt = sql<number>`coalesce(${thesis.lastEvidenceAt}, 0)`;
      const after = input.cursor ? decodeCursor(input.cursor) : null;
      const rows = await db
        .select()
        .from(thesis)
        .where(
          after
            ? or(
                lt(evidenceAt, after.at.getTime()),
                and(eq(evidenceAt, after.at.getTime()), lt(thesis.id, after.id))
              )
            : undefined
        )
        .orderBy(desc(evidenceAt), desc(thesis.id))
        .limit(PAGE + 1);
      const page = rows.slice(0, PAGE);
      const last = page.at(-1);
      return {
        items: page,
        nextCursor:
          rows.length > PAGE && last
            ? encodeCursor(last.lastEvidenceAt ?? new Date(0), last.id)
            : null,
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
      const [evidence, assessments, markers, override] = await Promise.all([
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
        openMarkers(db, "thesis", [row.id]),
        labelOverrideFor(db, "thesis", row.id),
      ]);
      return { thesis: row, evidence, assessments, markers, override };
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
      const [aliases, events, statements, markers] = await Promise.all([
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
            spanLanguage: assertion.spanLanguage,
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
        openMarkers(db, "entity", [row.id]),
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
        markers,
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
      const eventCount = sql<number>`count(distinct ${eventEntity.eventId})`;
      const topicEvents = db
        .select({ id: eventTopic.eventId })
        .from(eventTopic)
        .where(eq(eventTopic.topicId, row.id));
      const [entities, links] = await Promise.all([
        db
          .select({
            id: entity.id,
            name: entity.name,
            type: entity.type,
            events: eventCount,
          })
          .from(eventTopic)
          .innerJoin(eventEntity, eq(eventEntity.eventId, eventTopic.eventId))
          .innerJoin(entity, eq(entity.id, eventEntity.entityId))
          .where(eq(eventTopic.topicId, row.id))
          .groupBy(entity.id)
          .orderBy(desc(eventCount))
          .limit(TOPIC_ENTITIES),
        // How the topic's events relate: the graph of the story, parts within wholes.
        db
          .select({
            fromEventId: eventLink.fromEventId,
            toEventId: eventLink.toEventId,
            type: eventLink.type,
          })
          .from(eventLink)
          .where(
            and(
              inArray(eventLink.fromEventId, topicEvents),
              inArray(eventLink.toEventId, topicEvents)
            )
          ),
      ]);
      const shown = new Set(events.map((e) => e.id));
      return {
        topic: row,
        events,
        entities,
        links: links.filter(
          (l) => shown.has(l.fromEventId) && shown.has(l.toEventId)
        ),
      };
    }),

  // The outlets the ledger reads, for readers weighing who reports what.
  sources: protectedProcedure.handler(({ context: { core } }) =>
    core
      .select({
        id: source.id,
        name: source.name,
        homepage: source.homepage,
        kind: source.kind,
        bloc: source.bloc,
        originGroup: source.originGroup,
        country: source.country,
        language: source.language,
      })
      .from(source)
      // A paused source is not being read.
      .where(and(eq(source.active, true), eq(source.paused, false)))
      .orderBy(source.name)
  ),

  search: protectedProcedure
    .input(z.object({ q: z.string().min(2).max(100) }))
    .handler(async ({ context: { db }, input }) => {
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
          .where(like(entityAlias.alias, pattern))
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
