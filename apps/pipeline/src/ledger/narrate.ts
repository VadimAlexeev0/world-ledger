import {
  assertion,
  claim,
  entity,
  event,
  eventEntity,
  eventLink,
  eventTopic,
  topic,
} from "@world-ledger/db/schema/ledger";
import type { Understanding } from "@world-ledger/db/schema/ledger";
import { formatClaimTime } from "@world-ledger/ledger/claim-time";
import { newId } from "@world-ledger/ledger/ids";
import { identityKey, slugify } from "@world-ledger/ledger/keys";
import { narrationSchema } from "@world-ledger/ledger/stages";
import type { Effort } from "@world-ledger/llm/config";
import {
  NARRATE_PROMPT_VERSION,
  NARRATE_SYSTEM,
  buildNarratePrompt,
} from "@world-ledger/llm/prompts/narrate";
import type { NarrateInput } from "@world-ledger/llm/prompts/narrate";
import { and, desc, eq, inArray, isNull, or, sql } from "drizzle-orm";
import type { BatchItem } from "drizzle-orm/batch";

import { addMarker } from "../markers";
import type { Services } from "../services";
import { enqueueTasks } from "../tasks/messages";
import { dateBucket, queryVectors } from "../vectors";

// The best-attested claims carry the account; the newest are added so a fresh development is
// never cut from a long-running event.
const NARRATE_CLAIMS = 60;
const NARRATE_NEWEST = 20;
const ACTORS_PER_CLAIM = 4;
const RELATED_LIMIT = 10;
const VECTOR_RELATED = 8;
const RELATED_SUMMARY_CHARS = 400;
const NARRATE_ENTITIES = 30;
const KNOWN_TOPICS = 15;

const loadTopics = ({ db }: Services, eventIds: string[]) =>
  eventIds.length === 0
    ? []
    : db
        .select({ eventId: eventTopic.eventId, name: topic.name })
        .from(eventTopic)
        .innerJoin(topic, eq(topic.id, eventTopic.topicId))
        .where(inArray(eventTopic.eventId, eventIds));

const loadRelated = async (
  services: Services,
  current: { id: string; title: string; summary: string }
) => {
  const { db, env } = services;
  const [linked, byVector] = await Promise.all([
    db
      .select({ from: eventLink.fromEventId, to: eventLink.toEventId })
      .from(eventLink)
      .where(
        or(
          eq(eventLink.fromEventId, current.id),
          eq(eventLink.toEventId, current.id)
        )
      ),
    queryVectors(
      env.AI,
      env.EVENT_INDEX,
      `${current.title}\n${current.summary}`,
      { topK: VECTOR_RELATED }
    ),
  ]);
  const ids = [
    ...new Set([
      ...linked.flatMap((l) => [l.from, l.to]),
      ...byVector.map((v) => v.id),
    ]),
  ]
    .filter((id) => id !== current.id)
    .slice(0, RELATED_LIMIT);
  if (ids.length === 0) {
    return [];
  }
  const [rows, topics] = await Promise.all([
    db
      .select({
        id: event.id,
        title: event.title,
        summary: event.summary,
        timeStart: event.timeStart,
      })
      .from(event)
      .where(and(inArray(event.id, ids), isNull(event.mergedInto))),
    loadTopics(services, ids),
  ]);
  return rows.map((r) => ({
    ...r,
    summary: r.summary.slice(0, RELATED_SUMMARY_CHARS),
    topics: topics.filter((t) => t.eventId === r.id).map((t) => t.name),
  }));
};

const loadEntities = ({ db }: Services, eventId: string) =>
  db
    .select({ name: entity.name, type: entity.type, role: eventEntity.role })
    .from(eventEntity)
    .innerJoin(entity, eq(entity.id, eventEntity.entityId))
    .where(eq(eventEntity.eventId, eventId))
    .limit(NARRATE_ENTITIES);

// Subjects the ledger already follows around this event's parties, so one subject keeps one name.
const loadKnownTopics = async ({ db }: Services, eventId: string) => {
  const rows = await db.all<{ name: string }>(sql`
    select t.name as name, count(distinct et.event_id) as n
    from event_entity mine
    join event_entity other on other.entity_id = mine.entity_id and other.event_id != mine.event_id
    join event_topic et on et.event_id = other.event_id
    join topic t on t.id = et.topic_id
    where mine.event_id = ${eventId} and mine.role in ('actor', 'target', 'affected')
    group by t.id order by n desc limit ${KNOWN_TOPICS}`);
  return rows.map((r) => r.name);
};

const loadClaims = async (
  { db }: Services,
  eventId: string
): Promise<NarrateInput["claims"]> => {
  const columns = {
    id: claim.id,
    proposition: claim.proposition,
    modality: claim.modality,
    central: claim.central,
    label: claim.trustLabel,
    assertions: claim.assertionCount,
    originGroups: claim.originGroupCount,
    timeStart: claim.timeStart,
    timePrecision: claim.timePrecision,
  };
  const current = and(eq(claim.eventId, eventId), isNull(claim.supersededBy));
  const [best, newest] = await Promise.all([
    db
      .select(columns)
      .from(claim)
      .where(current)
      .orderBy(
        desc(claim.central),
        desc(claim.assertionCount),
        desc(claim.createdAt)
      )
      .limit(NARRATE_CLAIMS),
    db
      .select(columns)
      .from(claim)
      .where(current)
      .orderBy(desc(claim.createdAt))
      .limit(NARRATE_NEWEST),
  ]);
  const claims = [
    ...new Map([...best, ...newest].map((c) => [c.id, c])).values(),
  ];
  if (claims.length === 0) {
    return [];
  }
  const actors = await db
    .selectDistinct({
      claimId: assertion.claimId,
      actor: assertion.actorLabel,
      stance: assertion.stance,
    })
    .from(assertion)
    .where(
      inArray(
        assertion.claimId,
        claims.map((c) => c.id)
      )
    );
  const who = (claimId: string, stances: string[]) => [
    ...new Set(
      actors
        .filter((a) => a.claimId === claimId && stances.includes(a.stance))
        .map((a) => a.actor)
    ),
  ];
  return claims.map(({ timeStart, timePrecision, ...c }) => ({
    ...c,
    when: formatClaimTime({ timeStart, timePrecision }),
    asserters: who(c.id, ["asserts", "supports"]).slice(0, ACTORS_PER_CLAIM),
    deniers: who(c.id, ["denies"]).slice(0, ACTORS_PER_CLAIM),
  }));
};

/**
 * Rewrites a news event's title, summary and current understanding, and its links and topics,
 * from its claims as they stand (§6.6). Trials pass write: false to see the account only.
 */
export const narrateEvent = async (
  services: Services,
  eventId: string,
  {
    write = true,
    effort,
    promptTag,
  }: { write?: boolean; effort?: Effort; promptTag?: string } = {}
) => {
  const { db, env } = services;
  const [current] = await db
    .select()
    .from(event)
    .where(eq(event.id, eventId))
    .limit(1);
  if (!current || current.mergedInto) {
    return null;
  }
  const [claims, topics, related, entities, knownTopics] = await Promise.all([
    loadClaims(services, eventId),
    loadTopics(services, [eventId]),
    loadRelated(services, current),
    loadEntities(services, eventId),
    loadKnownTopics(services, eventId),
  ]);
  if (claims.length === 0) {
    return null;
  }
  const narration = await services.llm.run({
    stage: "narrate",
    effort,
    promptVersion: promptTag
      ? `${NARRATE_PROMPT_VERSION}+${promptTag}`
      : NARRATE_PROMPT_VERSION,
    system: NARRATE_SYSTEM,
    prompt: buildNarratePrompt({
      event: {
        id: current.id,
        title: current.title,
        summary: current.summary,
        type: current.type,
        place: current.placeName,
        country: current.country,
        timeStart: current.timeStart,
        impact: current.impact,
        understanding: (current.understanding?.statements ?? []).map(
          (s) => s.text
        ),
        topics: topics.map((t) => t.name),
      },
      entities,
      claims,
      related,
      knownTopics,
    }),
    schema: narrationSchema,
    refId: eventId,
  });
  const known = new Set(claims.map((c) => c.id));
  const relatedIds = new Set(related.map((r) => r.id));
  const understanding: Understanding = {
    statements: narration.understanding.statements.map((s) => ({
      text: s.text,
      claimIds: s.claims.filter((id) => known.has(id)),
    })),
    openQuestions: narration.understanding.open_questions,
    analysis: narration.understanding.analysis,
  };
  const links = narration.links.filter((l) => relatedIds.has(l.event_id));
  const duplicates = narration.duplicate_of.filter((d) =>
    relatedIds.has(d.event_id)
  );
  if (!write) {
    return { narration, claims: claims.length, related: related.length };
  }

  const statements: BatchItem<"sqlite">[] = [
    db
      .update(event)
      .set({
        title: narration.title,
        summary: narration.summary,
        understanding,
        updatedAt: new Date(),
      })
      .where(eq(event.id, eventId)),
  ];
  for (const link of links) {
    statements.push(
      db
        .insert(eventLink)
        .values({
          id: newId("lk"),
          fromEventId: eventId,
          toEventId: link.event_id,
          type: link.type,
          rationale: link.rationale,
          confidence: link.confidence,
        })
        .onConflictDoNothing()
    );
  }
  // Topics are matched by identity key, so "Iran's nuclear programme" and "Iran nuclear program"
  // are one topic, named as first written.
  for (const name of narration.topics) {
    const slug = slugify(name);
    const key = identityKey(name);
    if (slug && key) {
      statements.push(
        db
          .insert(topic)
          .values({ id: newId("tp"), slug, name, nameKey: key })
          .onConflictDoNothing(),
        db.run(sql`insert or ignore into event_topic (event_id, topic_id)
          select ${eventId}, id from topic where name_key = ${key} or slug = ${slug}
          order by created_at limit 1`)
      );
    }
  }
  await db.batch(statements as [BatchItem<"sqlite">, ...BatchItem<"sqlite">[]]);
  for (const duplicate of duplicates) {
    // oxlint-disable-next-line no-await-in-loop -- rare path
    await addMarker(db, {
      kind: "duplicate_suspected",
      targetType: "event",
      targetId: eventId,
      message: `May duplicate another event: ${duplicate.reason}`,
      detail: { otherEventId: duplicate.event_id },
    });
  }
  // The event's retrieval vector follows its text.
  await enqueueTasks(env.TASK_QUEUE, [
    {
      kind: "index_vectors",
      index: "event",
      records: [
        {
          id: eventId,
          text: `${narration.title}\n${narration.summary}`,
          metadata: {
            date_bucket: dateBucket(current.timeStart),
            country: current.country ?? "",
            family: current.family,
          },
        },
      ],
    },
  ]);
  return { narration, claims: claims.length, related: related.length };
};
