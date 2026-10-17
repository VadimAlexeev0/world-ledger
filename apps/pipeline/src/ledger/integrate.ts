import { document, source } from "@world-ledger/db/schema/ingest";
import {
  assertion,
  claim,
  claimRelation,
  event,
  eventDocument,
  eventLink,
  eventTopic,
  eventUpdate,
  extraction,
  integrationReceipt,
  mention,
  topic,
} from "@world-ledger/db/schema/ledger";
import type { RelayHop, Understanding } from "@world-ledger/db/schema/ledger";
import type {
  VerifiedClaim,
  VerifiedExtraction,
} from "@world-ledger/ledger/extraction";
import { newId } from "@world-ledger/ledger/ids";
import { slugify } from "@world-ledger/ledger/keys";
import {
  PLAN_VERSION,
  isNewRef,
  validatePlan,
  writePlanSchema,
} from "@world-ledger/ledger/plan";
import type { WritePlan } from "@world-ledger/ledger/plan";
import {
  INTEGRATE_PROMPT_VERSION,
  INTEGRATE_SYSTEM,
  buildIntegratePrompt,
} from "@world-ledger/llm/prompts/integrate";
import type {
  IncomingDocument,
  IntegrateInput,
} from "@world-ledger/llm/prompts/integrate";
import { and, eq, inArray, isNull, or, sql } from "drizzle-orm";
import type { BatchItem } from "drizzle-orm/batch";

import { sha256 } from "../ingest/url";
import { addMarker } from "../markers";
import type { Services } from "../services";
import { enqueueTasks } from "../tasks/messages";
import { dateBucket, queryVectors, upsertVectors } from "../vectors";
import type { PendingItem } from "./rpc";

const RELATED_LIMIT = 10;
const VECTOR_RELATED = 8;
const ANONYMOUS_ACTOR =
  /\b(?:sources?|officials?|reports?|residents?|witnesses?|people)\b/iu;

interface IncomingContext {
  doc: {
    id: string;
    title: string | null;
    language: string | null;
    publishedAt: Date | null;
    sourceId: string;
    sourceName: string;
    originGroup: string;
    bloc: string;
  };
  occurrenceKey: string;
  occurrenceSummary: string;
  claims: VerifiedClaim[];
  ref: string;
}

const loadIncoming = async (
  { db }: Services,
  items: PendingItem[]
): Promise<IncomingContext[]> => {
  const documentIds = [...new Set(items.map((i) => i.documentId))];
  const [docs, extractions] = await Promise.all([
    db
      .select({
        id: document.id,
        title: document.title,
        language: document.language,
        publishedAt: document.publishedAt,
        sourceId: source.id,
        sourceName: source.name,
        originGroup: source.originGroup,
        bloc: source.bloc,
      })
      .from(document)
      .innerJoin(source, eq(source.id, document.sourceId))
      .where(inArray(document.id, documentIds)),
    db
      .select({ documentId: extraction.documentId, output: extraction.output })
      .from(extraction)
      .where(inArray(extraction.documentId, documentIds)),
  ]);
  return items.flatMap((item, index) => {
    const doc = docs.find((d) => d.id === item.documentId);
    const output = extractions.find((e) => e.documentId === item.documentId)
      ?.output as VerifiedExtraction | undefined;
    const occurrence = output?.occurrences.find(
      (o) => o.key === item.occurrenceKey
    );
    if (!(doc && output && occurrence)) {
      return [];
    }
    return [
      {
        doc,
        occurrenceKey: item.occurrenceKey,
        occurrenceSummary: occurrence.summary,
        claims: output.claims.filter(
          (c) => c.occurrence === item.occurrenceKey
        ),
        ref: `d${index + 1}`,
      },
    ];
  });
};

const loadExistingClaims = async ({ db }: Services, eventId: string) => {
  const [claims, origins] = await Promise.all([
    db
      .select({
        id: claim.id,
        proposition: claim.proposition,
        modality: claim.modality,
        label: claim.trustLabel,
        assertions: claim.assertionCount,
      })
      .from(claim)
      .where(and(eq(claim.eventId, eventId), isNull(claim.supersededBy))),
    db
      .selectDistinct({
        claimId: assertion.claimId,
        originGroup: assertion.originGroup,
      })
      .from(assertion)
      .innerJoin(claim, eq(claim.id, assertion.claimId))
      .where(eq(claim.eventId, eventId)),
  ]);
  return claims.map((c) => ({
    ...c,
    originGroups: origins
      .filter((o) => o.claimId === c.id)
      .map((o) => o.originGroup),
  }));
};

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
      {
        topK: VECTOR_RELATED,
      }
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
      .select({ id: event.id, title: event.title, timeStart: event.timeStart })
      .from(event)
      .where(and(inArray(event.id, ids), isNull(event.mergedInto))),
    loadTopics(services, ids),
  ]);
  return rows.map((r) => ({
    ...r,
    topics: topics.filter((t) => t.eventId === r.id).map((t) => t.name),
  }));
};

const toPromptDocuments = (incoming: IncomingContext[]): IncomingDocument[] =>
  incoming.map((item) => ({
    ref: item.ref,
    sourceName: item.doc.sourceName,
    originGroup: item.doc.originGroup,
    bloc: item.doc.bloc,
    title: item.doc.title,
    publishedAt: item.doc.publishedAt,
    occurrenceSummary: item.occurrenceSummary,
    claims: item.claims.map((c) => ({
      ref: `${item.ref}/${c.key}`,
      proposition: c.proposition,
      modality: c.modality,
      highImpact: c.high_impact,
      durable: c.durable,
      assertions: c.assertions.map((a) => ({
        actor: a.actor_label,
        relayChain: a.relay_chain,
        stance: a.stance,
        span: a.span_english ?? a.span,
      })),
    })),
  }));

// Used when the model cannot produce a valid plan: every incoming claim stands alone.
const fallbackPlan = (
  current: {
    title: string;
    summary: string;
    impact: WritePlan["event"]["impact"];
  },
  incoming: IncomingContext[]
): WritePlan => ({
  event: {
    title: current.title,
    summary: current.summary,
    impact: current.impact,
    boundary_confidence: "low",
  },
  claims: incoming.flatMap((item) =>
    item.claims.map((c) => ({
      ref: `new:${item.ref}-${c.key}`,
      proposition: c.proposition,
      modality: c.modality,
      high_impact: c.high_impact,
      durable: c.durable,
      extracted: [`${item.ref}/${c.key}`],
    }))
  ),
  relations: [],
  understanding: { statements: [], open_questions: [], analysis: null },
  update: {
    material: true,
    kind: "claims",
    headline: `New reporting from ${[...new Set(incoming.map((i) => i.doc.sourceName))].join(", ")}`,
  },
  links: [],
  topics: [],
  duplicate_of: [],
});

const planFor = async (
  services: Services,
  input: IntegrateInput,
  incoming: IncomingContext[],
  related: { id: string }[]
): Promise<{ plan: WritePlan; fallback: boolean; errors: string[] }> => {
  const context = {
    eventId: input.event.id,
    existingClaimIds: new Set(input.claims.map((c) => c.id)),
    incomingClaimRefs: new Set(
      incoming.flatMap((item) => item.claims.map((c) => `${item.ref}/${c.key}`))
    ),
    relatedEventIds: new Set(related.map((r) => r.id)),
  };
  let prompt = buildIntegratePrompt(input);
  let errors: string[] = [];
  for (let attempt = 0; attempt < 2; attempt += 1) {
    // oxlint-disable-next-line no-await-in-loop -- the second attempt depends on the first one's errors
    const plan = await services.llm.run({
      stage: "integrate",
      promptVersion: INTEGRATE_PROMPT_VERSION,
      system: INTEGRATE_SYSTEM,
      prompt,
      schema: writePlanSchema,
      refId: input.event.id,
    });
    errors = validatePlan(plan, context);
    if (errors.length === 0) {
      return { plan, fallback: false, errors };
    }
    prompt = `${buildIntegratePrompt(input)}

<previous_plan_errors>
Your previous plan was rejected by validation for these reasons. Produce a corrected plan.
${errors.map((e) => `- ${e}`).join("\n")}
</previous_plan_errors>`;
  }
  return {
    plan: fallbackPlan(
      {
        title: input.event.title,
        summary: input.event.summary,
        impact: input.event.impact as WritePlan["event"]["impact"],
      },
      incoming
    ),
    fallback: true,
    errors,
  };
};

const relayChainFor = (
  a: VerifiedClaim["assertions"][number],
  actorEntityId: string | null,
  outlet: string
): RelayHop[] => [
  { label: a.actor_label, entityId: actorEntityId },
  ...a.relay_chain.map((label) => ({ label, entityId: null })),
  { label: outlet, entityId: null },
];

export interface IntegrationResult {
  applied: boolean;
  material: boolean;
  touchedClaimIds: string[];
}

/** Integrates pending reporting into one event via a validated write plan applied in one D1 batch. */
interface WriteContext {
  services: Services;
  current: typeof event.$inferSelect;
  incoming: IncomingContext[];
  existingClaims: { id: string }[];
  plan: WritePlan;
  fallback: boolean;
  errors: string[];
  receiptId: string;
}

interface Write {
  statements: BatchItem<"sqlite">[];
  touchedIds: string[];
  newDurable: string[];
  material: boolean;
  idOf: (ref: string) => string;
}

const assertionStatement = (
  db: Services["db"],
  claimId: string,
  { doc }: IncomingContext,
  a: VerifiedClaim["assertions"][number],
  entityOfMention: Map<string, string | null>
) => {
  const actorEntityId = a.actor_mention
    ? (entityOfMention.get(`${doc.id}:${a.actor_mention}`) ?? null)
    : null;
  const anonymous = !actorEntityId && ANONYMOUS_ACTOR.test(a.actor_label);
  return db
    .insert(assertion)
    .values({
      id: newId("as"),
      claimId,
      documentId: doc.id,
      sourceId: doc.sourceId,
      originGroup: doc.originGroup,
      bloc: doc.bloc,
      actorEntityId,
      actorLabel: a.actor_label,
      relayChain: relayChainFor(a, actorEntityId, doc.sourceName),
      stance: a.stance,
      span: a.span,
      spanEnglish: a.span_english,
      spanLanguage: doc.language,
      spanStart: a.span_start,
      spanEnd: a.span_end,
      provenance: anonymous ? "partial" : "complete",
    })
    .onConflictDoNothing();
};

const claimStatements = (
  { services: { db }, current: { id: eventId }, plan }: WriteContext,
  idOf: (ref: string) => string,
  incomingByRef: Map<string, { item: IncomingContext; c: VerifiedClaim }>,
  entityOfMention: Map<string, string | null>,
  statements: BatchItem<"sqlite">[]
) => {
  const touched = new Set<string>();
  const newDurable: string[] = [];
  for (const planClaim of plan.claims) {
    const id = idOf(planClaim.ref);
    touched.add(id);
    if (isNewRef(planClaim.ref)) {
      statements.push(
        db.insert(claim).values({
          id,
          eventId,
          proposition: planClaim.proposition ?? "",
          modality: planClaim.modality ?? "fact",
          highImpact: planClaim.high_impact,
          durable: planClaim.durable,
        })
      );
      if (planClaim.durable) {
        newDurable.push(id);
      }
    }
    for (const ref of planClaim.extracted) {
      const found = incomingByRef.get(ref);
      for (const extracted of found?.c.assertions ?? []) {
        if (found) {
          statements.push(
            assertionStatement(db, id, found.item, extracted, entityOfMention)
          );
        }
      }
    }
  }

  return { touched, newDurable };
};

// Turns a validated plan into one transaction; the receipt goes first so a replay rolls it all back.
const buildWrite = async (ctx: WriteContext): Promise<Write> => {
  const {
    services,
    current,
    incoming,
    existingClaims,
    plan,
    fallback,
    errors,
    receiptId,
  } = ctx;
  const { db } = services;
  const eventId = current.id;
  const isFirst = existingClaims.length === 0;
  // Resolve plan refs to claim IDs.
  const claimIds = new Map<string, string>();
  for (const c of existingClaims) {
    claimIds.set(c.id, c.id);
  }
  for (const c of plan.claims) {
    if (isNewRef(c.ref)) {
      claimIds.set(c.ref, newId("cl"));
    }
  }
  const idOf = (ref: string): string => claimIds.get(ref) ?? ref;

  const incomingByRef = new Map<
    string,
    { item: IncomingContext; c: VerifiedClaim }
  >(
    incoming.flatMap((item) =>
      item.claims.map((c) => [`${item.ref}/${c.key}`, { item, c }] as const)
    )
  );
  const mentionRows = await db
    .select({ id: mention.id, entityId: mention.entityId })
    .from(mention)
    .where(
      inArray(
        mention.documentId,
        incoming.map((i) => i.doc.id)
      )
    );
  const entityOfMention = new Map(mentionRows.map((m) => [m.id, m.entityId]));

  const now = new Date();
  const statements: BatchItem<"sqlite">[] = [
    // First: a replay conflicts here and rolls back the whole batch.
    db.insert(integrationReceipt).values({
      id: receiptId,
      eventId,
      documentIds: incoming.map((i) => i.doc.id),
      plan,
    }),
  ];

  const { touched, newDurable } = claimStatements(
    ctx,
    idOf,
    incomingByRef,
    entityOfMention,
    statements
  );

  for (const relation of plan.relations) {
    statements.push(
      db
        .insert(claimRelation)
        .values({
          claimId: idOf(relation.claim),
          otherClaimId: idOf(relation.other),
          kind: relation.kind,
          rationale: relation.rationale,
        })
        .onConflictDoNothing()
    );
  }

  const understanding: Understanding = {
    statements: plan.understanding.statements.map((s) => ({
      text: s.text,
      claimIds: s.claims.map(idOf),
    })),
    openQuestions: plan.understanding.open_questions,
    analysis: plan.understanding.analysis,
  };
  const material = isFirst || plan.update.material;
  statements.push(
    db
      .update(event)
      .set({
        title: plan.event.title,
        summary: plan.event.summary,
        impact: plan.event.impact,
        boundaryConfidence: plan.event.boundary_confidence,
        // A fallback plan keeps the previous understanding rather than blanking it.
        understanding: fallback ? current.understanding : understanding,
        lastMaterialAt: material ? now : current.lastMaterialAt,
        updatedAt: now,
      })
      .where(eq(event.id, eventId))
  );

  const touchedIds = [...touched];
  for (const id of touchedIds) {
    statements.push(
      db.run(sql`update claim set
        assertion_count = (select count(*) from assertion where claim_id = ${id}),
        origin_group_count = (select count(distinct origin_group) from assertion where claim_id = ${id}),
        updated_at = ${now.getTime()}
        where id = ${id}`)
    );
  }
  statements.push(
    db.run(sql`update event set
      document_count = (select count(distinct document_id) from event_document where event_id = ${eventId}),
      origin_group_count = (select count(distinct a.origin_group) from assertion a join claim c on c.id = a.claim_id where c.event_id = ${eventId})
      where id = ${eventId}`),
    db.insert(eventUpdate).values({
      id: newId("up"),
      eventId,
      kind: isFirst ? "created" : plan.update.kind,
      material,
      headline: plan.update.headline,
      detail: fallback ? { fallback: true, errors } : null,
      claimIds: touchedIds,
      documentIds: incoming.map((i) => i.doc.id),
      createdAt: now,
    })
  );

  for (const link of plan.links) {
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

  for (const name of plan.topics) {
    const slug = slugify(name);
    if (slug) {
      statements.push(
        db
          .insert(topic)
          .values({ id: newId("tp"), slug, name })
          .onConflictDoNothing(),
        db.run(sql`insert or ignore into event_topic (event_id, topic_id)
          select ${eventId}, id from topic where slug = ${slug}`)
      );
    }
  }

  for (const item of incoming) {
    statements.push(
      db
        .update(eventDocument)
        .set({ integratedAt: now })
        .where(
          and(
            eq(eventDocument.eventId, eventId),
            eq(eventDocument.documentId, item.doc.id),
            eq(eventDocument.occurrenceKey, item.occurrenceKey)
          )
        )
    );
  }
  const documentIds = incoming.map((i) => i.doc.id);
  statements.push(
    db.run(sql`update document set status = 'processed', processed_at = ${now.getTime()}
      where id in (${sql.join(
        documentIds.map((id) => sql`${id}`),
        sql`, `
      )})
      and not exists (select 1 from event_document ed where ed.document_id = document.id and ed.integrated_at is null)`)
  );

  return { statements, touchedIds, newDurable, material, idOf };
};

// After the commit: downstream work, retrieval indexes, push, review flags.
const afterCommit = async (ctx: WriteContext, write: Write) => {
  const { services, current, plan, fallback, errors } = ctx;
  const { db, env } = services;
  const eventId = current.id;
  const { touchedIds, newDurable, material, idOf } = write;
  await enqueueTasks(env.TASK_QUEUE, [
    ...touchedIds.map((claimId) => ({
      kind: "assess_claim" as const,
      claimId,
    })),
    ...newDurable.map((claimId) => ({
      kind: "match_thesis" as const,
      claimId,
    })),
  ]);
  await upsertVectors(env.AI, env.EVENT_INDEX, [
    {
      id: eventId,
      text: `${plan.event.title}\n${plan.event.summary}`,
      metadata: {
        date_bucket: dateBucket(current.timeStart),
        country: current.country ?? "",
        family: current.family,
      },
    },
  ]);
  await upsertVectors(
    env.AI,
    env.CLAIM_INDEX,
    plan.claims
      .filter((c) => isNewRef(c.ref))
      .map((c) => ({
        id: idOf(c.ref),
        text: c.proposition ?? "",
        metadata: { kind: "claim" },
      }))
  );
  if (material) {
    await env.FEED_HUB.getByName("global").ping();
  }
  for (const duplicate of plan.duplicate_of) {
    // oxlint-disable-next-line no-await-in-loop -- rare path
    await addMarker(db, {
      kind: "duplicate_suspected",
      targetType: "event",
      targetId: eventId,
      message: `May duplicate another event: ${duplicate.reason}`,
      detail: { otherEventId: duplicate.event_id },
    });
  }
  if (fallback) {
    await addMarker(db, {
      kind: "stage_failure",
      targetType: "event",
      targetId: eventId,
      message:
        "Integration fell back to one claim per extracted claim after invalid plans",
      detail: { errors },
    });
  }
};

export const integrateEvent = async (
  services: Services,
  eventId: string,
  items: PendingItem[]
): Promise<IntegrationResult> => {
  const { db } = services;
  const [current] = await db
    .select()
    .from(event)
    .where(eq(event.id, eventId))
    .limit(1);
  if (!current) {
    throw new Error(`Event ${eventId} does not exist`);
  }
  const incoming = await loadIncoming(services, items);
  const keys = items
    .map((i) => `${i.documentId}/${i.occurrenceKey}`)
    .toSorted();
  const receiptId = await sha256(
    `${eventId}|${keys.join(",")}|${PLAN_VERSION}`
  );
  const [done] = await db
    .select({ id: integrationReceipt.id })
    .from(integrationReceipt)
    .where(eq(integrationReceipt.id, receiptId))
    .limit(1);
  if (done || incoming.length === 0) {
    return { applied: false, material: false, touchedClaimIds: [] };
  }

  const [existingClaims, topics, related] = await Promise.all([
    loadExistingClaims(services, eventId),
    loadTopics(services, [eventId]),
    loadRelated(services, current),
  ]);
  const input: IntegrateInput = {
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
    claims: existingClaims,
    documents: toPromptDocuments(incoming),
    related,
  };
  const { plan, fallback, errors } = await planFor(
    services,
    input,
    incoming,
    related
  );

  const ctx: WriteContext = {
    services,
    current,
    incoming,
    existingClaims,
    plan,
    fallback,
    errors,
    receiptId,
  };
  const write = await buildWrite(ctx);
  const { statements } = write;
  try {
    await db.batch(
      statements as [BatchItem<"sqlite">, ...BatchItem<"sqlite">[]]
    );
  } catch (error) {
    if (String(error).includes("integration_receipt.id")) {
      return { applied: false, material: false, touchedClaimIds: [] };
    }
    throw error;
  }

  await afterCommit(ctx, write);
  return {
    applied: true,
    material: write.material,
    touchedClaimIds: write.touchedIds,
  };
};
