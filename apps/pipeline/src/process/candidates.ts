import { entity, event, eventEntity } from "@world-ledger/db/schema/ledger";
import type { VerifiedExtraction } from "@world-ledger/ledger/extraction";
import { familyOf } from "@world-ledger/ledger/taxonomy";
import type {
  EventCandidate,
  OccurrenceForMatch,
} from "@world-ledger/llm/prompts/match";
import {
  and,
  between,
  desc,
  eq,
  gte,
  inArray,
  isNull,
  or,
  sql,
} from "drizzle-orm";

import type { Services } from "../services";
import { dateBuckets, queryVectors } from "../vectors";
import type { MentionResolution } from "./resolve";

type Occurrence = VerifiedExtraction["occurrences"][number];

const DAY_MS = 86_400_000;
// Retrieval needs the main participants only; also bounds the `in (...)` lists built from them.
const MAX_PARTICIPANTS = 30;
const MAX_CANDIDATES = 10;
const SQL_CANDIDATES = 15;
const VECTOR_CANDIDATES = 10;

// How far either side of the reported time an event can sit, by time precision.
const windowDays: Record<string, number> = {
  minute: 3,
  hour: 3,
  day: 4,
  week: 12,
  month: 45,
  year: 400,
};

export const parseOccurrenceTime = (value: string, fallback: Date): Date => {
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? fallback : parsed;
};

export const occurrenceWindow = (o: Occurrence, fallback: Date) => {
  const at = parseOccurrenceTime(o.time_start, fallback);
  const days = windowDays[o.time_precision] ?? windowDays.day ?? 4;
  return {
    at,
    from: new Date(at.getTime() - days * DAY_MS),
    to: new Date(at.getTime() + days * DAY_MS),
  };
};

export const participantEntityIds = (
  extraction: VerifiedExtraction,
  occurrenceKey: string,
  resolution: MentionResolution
): string[] => {
  const occurrence = extraction.occurrences.find(
    (o) => o.key === occurrenceKey
  );
  return [
    ...new Set(
      (occurrence?.participants ?? []).flatMap((p) => {
        const id = resolution[p.mention];
        return id ? [id] : [];
      })
    ),
  ].slice(0, MAX_PARTICIPANTS);
};

export const occurrenceForMatch = (
  extraction: VerifiedExtraction,
  o: Occurrence
): OccurrenceForMatch => {
  const names = new Map(extraction.mentions.map((m) => [m.key, m.name]));
  return {
    key: o.key,
    type: o.type,
    summary: o.summary,
    place: o.place,
    country: o.country,
    timeStart: o.time_start,
    timePrecision: o.time_precision,
    background: o.background === true,
    participants: o.participants.map(
      (p) => `${names.get(p.mention) ?? p.mention} (${p.role})`
    ),
    claims: extraction.claims
      .filter((c) => c.occurrence === o.key)
      .map((c) => c.proposition),
  };
};

export const occurrenceText = (o: OccurrenceForMatch): string =>
  [o.summary, ...o.claims].join("\n");

export const loadEventCandidates = async (
  { db }: Services,
  ids: string[]
): Promise<EventCandidate[]> => {
  if (ids.length === 0) {
    return [];
  }
  const [rows, entities] = await Promise.all([
    db
      .select({
        id: event.id,
        title: event.title,
        summary: event.summary,
        type: event.type,
        place: event.placeName,
        country: event.country,
        timeStart: event.timeStart,
        timePrecision: event.timePrecision,
      })
      .from(event)
      .where(and(inArray(event.id, ids), isNull(event.mergedInto))),
    db
      .select({ eventId: eventEntity.eventId, name: entity.name })
      .from(eventEntity)
      .innerJoin(entity, eq(entity.id, eventEntity.entityId))
      .where(inArray(eventEntity.eventId, ids)),
  ]);
  const order = new Map(ids.map((id, i) => [id, i]));
  return rows
    .map((row) => ({
      ...row,
      entities: [
        ...new Set(
          entities.filter((e) => e.eventId === row.id).map((e) => e.name)
        ),
      ],
    }))
    .toSorted((a, b) => (order.get(a.id) ?? 0) - (order.get(b.id) ?? 0));
};

/** Candidate events for an occurrence: time/place/family in SQL, Vectorize neighbours, entity overlap. */
export const findEventCandidates = async (
  services: Services,
  extraction: VerifiedExtraction,
  o: Occurrence,
  entityIds: string[],
  publishedAt: Date
): Promise<string[]> => {
  const { db, env } = services;
  const { from, to } = occurrenceWindow(o, publishedAt);
  const family = familyOf(o.type);
  const placeOrFamily = o.country
    ? or(eq(event.family, family), eq(event.country, o.country))
    : eq(event.family, family);

  const [bySql, byVector, byEntities] = await Promise.all([
    db
      .select({ id: event.id })
      .from(event)
      .where(
        and(
          isNull(event.mergedInto),
          between(event.timeStart, from, to),
          placeOrFamily
        )
      )
      .orderBy(desc(event.updatedAt))
      .limit(SQL_CANDIDATES),
    queryVectors(
      env.AI,
      env.EVENT_INDEX,
      occurrenceText(occurrenceForMatch(extraction, o)),
      {
        topK: VECTOR_CANDIDATES,
        filter: { date_bucket: { $in: dateBuckets(from, to) } },
      }
    ),
    entityIds.length > 0
      ? db
          .select({ id: eventEntity.eventId, overlap: sql<number>`count(*)` })
          .from(eventEntity)
          .innerJoin(event, eq(event.id, eventEntity.eventId))
          .where(
            and(
              inArray(eventEntity.entityId, entityIds),
              between(event.timeStart, from, to),
              isNull(event.mergedInto)
            )
          )
          .groupBy(eventEntity.eventId)
          .orderBy(desc(sql`count(*)`))
          .limit(SQL_CANDIDATES)
      : Promise.resolve([]),
  ]);

  // Rank by agreement across retrieval paths, vectors first.
  const score = new Map<string, number>();
  const bump = (id: string, value: number) =>
    score.set(id, (score.get(id) ?? 0) + value);
  for (const v of byVector) {
    bump(v.id, 1 + v.score);
  }
  for (const e of byEntities) {
    bump(e.id, Math.min(e.overlap, 3) * 0.5);
  }
  for (const s of bySql) {
    bump(s.id, 0.5);
  }
  return [...score.entries()]
    .toSorted((a, b) => b[1] - a[1])
    .slice(0, MAX_CANDIDATES)
    .map(([id]) => id);
};

const RECENT_HOURS = 12;
const HOUR_MS = 3_600_000;

/**
 * Events created since placement looked, or too recently to be in Vectorize: what the
 * CreationGate rechecks.
 * Busy hours create dozens of events a minute, so recency alone would push a duplicate out of
 * view: candidates sit in the occurrence's time window and rank by shared participants first.
 */
export const findRecentEvents = async (
  { db }: Services,
  o: Occurrence,
  entityIds: string[],
  publishedAt: Date,
  createdAfter: Date
): Promise<string[]> => {
  const since = new Date(
    Math.max(Date.now() - RECENT_HOURS * HOUR_MS, createdAfter.getTime())
  );
  const { from, to } = occurrenceWindow(o, publishedAt);
  const family = familyOf(o.type);
  const conditions = [eq(event.family, family)];
  if (o.country) {
    conditions.push(eq(event.country, o.country));
  }
  // Without participants there is nothing to share, and SQLite would read a constant sort key
  // ("order by 0") as a column position.
  const order = [desc(event.createdAt)];
  if (entityIds.length > 0) {
    const shared = sql<number>`(select count(*) from ${eventEntity} where ${eventEntity.eventId} = ${event.id} and ${inArray(eventEntity.entityId, entityIds)})`;
    conditions.push(sql`${shared} > 0`);
    order.unshift(desc(shared));
  }
  const rows = await db
    .select({ id: event.id })
    .from(event)
    .where(
      and(
        gte(event.createdAt, since),
        isNull(event.mergedInto),
        between(event.timeStart, from, to),
        or(...conditions)
      )
    )
    .orderBy(...order)
    .limit(MAX_CANDIDATES * 2);
  return rows.map((r) => r.id);
};
