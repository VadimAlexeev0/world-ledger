import { chunk } from "@world-ledger/db/limits";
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
  impacts,
  integrationReceipt,
  mention,
  topic,
} from "@world-ledger/db/schema/ledger";
import type {
  IntegrationEffects,
  RelayHop,
  Understanding,
} from "@world-ledger/db/schema/ledger";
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
import { ANONYMOUS_ACTOR } from "@world-ledger/ledger/trust";
import { LlmOutputError } from "@world-ledger/llm/client";
import type { Effort } from "@world-ledger/llm/config";
import {
  INTEGRATE_PROMPT_VERSION,
  INTEGRATE_SYSTEM,
  buildIntegratePrompt,
} from "@world-ledger/llm/prompts/integrate";
import type {
  IncomingDocument,
  IntegrateInput,
} from "@world-ledger/llm/prompts/integrate";
import { LlmRefusalError } from "@world-ledger/llm/refusal-error";
import { and, eq, inArray, isNull, or, sql } from "drizzle-orm";
import type { BatchItem } from "drizzle-orm/batch";

import { sha256 } from "../ingest/url";
import { addMarker } from "../markers";
import type { Services } from "../services";
import { ASSESS_SETTLE_SECONDS, enqueueTasks } from "../tasks/messages";
import { dateBucket, queryVectors } from "../vectors";
import type { PendingItem } from "./rpc";

const RELATED_LIMIT = 10;
const MAX_PROMPT_CLAIMS = 60;
const VECTOR_TASK_RECORDS = 50;
const VECTOR_RELATED = 8;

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
  // The document recalls this happening to explain other news.
  background: boolean;
  claims: VerifiedClaim[];
  ref: string;
}

// Only placements not yet integrated: a replayed or re-enqueued item is a no-op (single writer per event).
const loadIncoming = async (
  { db }: Services,
  eventId: string,
  pending: PendingItem[],
  { includeIntegrated = false } = {}
): Promise<IncomingContext[]> => {
  const documentIds = [...new Set(pending.map((i) => i.documentId))];
  const open = await db
    .select({
      documentId: eventDocument.documentId,
      occurrenceKey: eventDocument.occurrenceKey,
    })
    .from(eventDocument)
    .where(
      and(
        eq(eventDocument.eventId, eventId),
        inArray(eventDocument.documentId, documentIds),
        includeIntegrated ? undefined : isNull(eventDocument.integratedAt)
      )
    );
  const openKeys = new Set(
    open.map((o) => `${o.documentId}/${o.occurrenceKey}`)
  );
  const items = pending.filter((i) =>
    openKeys.has(`${i.documentId}/${i.occurrenceKey}`)
  );
  if (items.length === 0) {
    return [];
  }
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
        // Extractions before extract-4 carry no flag: they recorded news only.
        background: occurrence.background === true,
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
    background: item.background,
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
  current: { impact: WritePlan["event"]["impact"] },
  incoming: IncomingContext[]
): WritePlan => ({
  event: {
    title: null,
    summary: null,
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
  // The previous understanding stands rather than being blanked.
  understanding: null,
  update: {
    material: true,
    kind: "claims",
    headline: `New reporting from ${[...new Set(incoming.map((i) => i.doc.sourceName))].join(", ")}`,
  },
  links: [],
  topics: [],
  duplicate_of: [],
});

// Returns the plan, or a reason when the model refused or returned unusable output.
const planOnce = async (
  services: Services,
  eventId: string,
  prompt: string,
  trial: { effort?: Effort; promptTag?: string } = {}
): Promise<WritePlan | string> => {
  try {
    return await services.llm.run({
      stage: "integrate",
      effort: trial.effort,
      promptVersion: trial.promptTag
        ? `${INTEGRATE_PROMPT_VERSION}+${trial.promptTag}`
        : INTEGRATE_PROMPT_VERSION,
      system: INTEGRATE_SYSTEM,
      prompt,
      schema: writePlanSchema,
      refId: eventId,
    });
  } catch (error) {
    if (error instanceof LlmRefusalError) {
      await addMarker(services.db, {
        kind: "refusal",
        targetType: "event",
        targetId: eventId,
        message: `Integration was refused: ${error.message}`,
      });
      return error.message;
    }
    if (error instanceof LlmOutputError) {
      return error.message;
    }
    throw error;
  }
};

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
    isNew: input.claims.length === 0,
  };
  let prompt = buildIntegratePrompt(input);
  let errors: string[] = [];
  for (let attempt = 0; attempt < 2; attempt += 1) {
    // oxlint-disable-next-line no-await-in-loop -- the second attempt depends on the first one's errors
    const plan = await planOnce(services, input.event.id, prompt);
    if (typeof plan === "string") {
      // The model could not produce a plan at all; retrying the same prompt would only spend more.
      errors = [plan];
      break;
    }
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
      { impact: input.event.impact as WritePlan["event"]["impact"] },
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
  effects: IntegrationEffects;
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
    // Only claims that gain evidence change; mentioning an existing claim alone does not.
    if (isNewRef(planClaim.ref) || planClaim.extracted.length > 0) {
      touched.add(id);
    }
    if (isNewRef(planClaim.ref)) {
      const origin = planClaim.extracted
        .map((ref) => incomingByRef.get(ref))
        .find(Boolean);
      statements.push(
        db.insert(claim).values({
          id,
          eventId,
          proposition: planClaim.proposition ?? "",
          modality: planClaim.modality ?? "fact",
          highImpact: planClaim.high_impact,
          durable: planClaim.durable,
          selfAttested: origin?.c.self_attested === true,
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
const updateKind = (
  isFirst: boolean,
  escalated: boolean,
  planned: WritePlan["update"]["kind"]
) => {
  if (isFirst) {
    return "created";
  }
  // New claims outrank the escalation as the headline kind; framing-only changes do not.
  return escalated && planned === "context" ? "materiality" : planned;
};

// A plan without understanding leaves the current one standing: the update was not material.
const nextUnderstanding = (
  plan: WriteContext["plan"],
  current: Understanding | null,
  idOf: (ref: string) => string
): Understanding | null =>
  plan.understanding
    ? {
        statements: plan.understanding.statements.map((s) => ({
          text: s.text,
          claimIds: s.claims.map(idOf),
        })),
        openQuestions: plan.understanding.open_questions,
        analysis: plan.understanding.analysis,
      }
    : current;

// Background recaps enrich the record quietly: an event known only from them stays out of the
// stream until news reporting reaches it, and on a news event they count only when the plan
// finds them material.
export const streamStatus = (s: {
  wasBackground: boolean;
  isFirst: boolean;
  newsArrived: boolean;
  planned: boolean;
}) => {
  const background = s.wasBackground && !s.newsArrived;
  const firstNews = s.newsArrived && (s.isFirst || s.wasBackground);
  return { background, material: !background && (firstNews || s.planned) };
};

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
  const statements: BatchItem<"sqlite">[] = [];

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

  const understanding = nextUnderstanding(plan, current.understanding, idOf);
  const title = plan.event.title ?? current.title;
  const summary = plan.event.summary ?? current.summary;
  // An impact escalation is itself material news (§3 Event Update, kind materiality).
  const escalated =
    !isFirst &&
    impacts.indexOf(plan.event.impact) > impacts.indexOf(current.impact);
  const { background, material } = streamStatus({
    wasBackground: current.background,
    isFirst,
    newsArrived: incoming.some((item) => !item.background),
    planned: plan.update.material || escalated,
  });
  statements.push(
    db
      .update(event)
      .set({
        title,
        summary,
        impact: plan.event.impact,
        boundaryConfidence: plan.event.boundary_confidence,
        understanding,
        background,
        lastMaterialAt: material ? now : current.lastMaterialAt,
        updatedAt: now,
      })
      .where(eq(event.id, eventId))
  );

  for (const relation of plan.relations) {
    touched.add(idOf(relation.claim));
    touched.add(idOf(relation.other));
  }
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
      kind: updateKind(isFirst, escalated, plan.update.kind),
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

  const effects: IntegrationEffects = {
    touchedClaimIds: touchedIds,
    newDurableClaimIds: newDurable,
    newClaims: plan.claims
      .filter((c) => isNewRef(c.ref))
      .map((c) => ({ id: idOf(c.ref), proposition: c.proposition ?? "" })),
    material,
    title,
    summary,
    // The event's retrieval vector only changes with its text.
    reindex: title !== current.title || summary !== current.summary,
    duplicates: plan.duplicate_of.map((d) => ({
      eventId: d.event_id,
      reason: d.reason,
    })),
    fallbackErrors: fallback ? errors : null,
  };
  // First: a replay conflicts here and rolls back the whole batch.
  statements.unshift(
    db.insert(integrationReceipt).values({
      id: receiptId,
      eventId,
      documentIds: incoming.map((i) => i.doc.id),
      plan,
      effects,
    })
  );
  return { statements, effects };
};

// After the commit: downstream work, retrieval indexes, push, review flags. Every effect is
// idempotent, so a crash part-way is repaired by replaying the receipt on the next integration.
const applyEffects = async (
  services: Services,
  current: typeof event.$inferSelect,
  receiptId: string,
  effects: IntegrationEffects
) => {
  const { db, env } = services;
  const eventId = current.id;
  const created = new Set(effects.newClaims.map((c) => c.id));
  const existing = effects.touchedClaimIds.filter((id) => !created.has(id));
  await enqueueTasks(env.TASK_QUEUE, [
    ...(created.size > 0
      ? [{ kind: "assess_claims" as const, eventId, claimIds: [...created] }]
      : []),
    ...effects.newDurableClaimIds.map((claimId) => ({
      kind: "match_thesis" as const,
      claimId,
    })),
  ]);
  // Existing claims are reassessed once their evidence settles: a burst of reports on a busy
  // event costs one reassessment, and the evidence key skips claims whose evidence is unchanged.
  if (existing.length > 0) {
    await enqueueTasks(
      env.TASK_QUEUE,
      [{ kind: "assess_claims", eventId, claimIds: existing }],
      { delaySeconds: ASSESS_SETTLE_SECONDS }
    );
  }
  const claimRecords = effects.newClaims.map((c) => ({
    id: c.id,
    text: c.proposition,
    metadata: { kind: "claim" },
  }));
  const eventRecord = {
    id: eventId,
    text: `${effects.title}\n${effects.summary}`,
    metadata: {
      date_bucket: dateBucket(current.timeStart),
      country: current.country ?? "",
      family: current.family,
    },
  };
  await enqueueTasks(env.TASK_QUEUE, [
    ...(effects.reindex
      ? [
          {
            kind: "index_vectors" as const,
            index: "event" as const,
            records: [eventRecord],
          },
        ]
      : []),
    // Queue messages are capped in size, so claim records go in small groups.
    ...chunk(claimRecords, VECTOR_TASK_RECORDS).map((records) => ({
      kind: "index_vectors" as const,
      index: "claim" as const,
      records,
    })),
  ]);
  for (const duplicate of effects.duplicates) {
    // oxlint-disable-next-line no-await-in-loop -- rare path
    await addMarker(db, {
      kind: "duplicate_suspected",
      targetType: "event",
      targetId: eventId,
      message: `May duplicate another event: ${duplicate.reason}`,
      detail: { otherEventId: duplicate.eventId },
    });
  }
  if (effects.fallbackErrors) {
    await addMarker(db, {
      kind: "stage_failure",
      targetType: "event",
      targetId: eventId,
      message: "Integration fell back to one claim per extracted claim",
      detail: { errors: effects.fallbackErrors },
    });
  }
  await db
    .update(integrationReceipt)
    .set({ effectsAppliedAt: new Date() })
    .where(eq(integrationReceipt.id, receiptId));
  if (effects.material) {
    await env.FEED_HUB.getByName("global").ping();
  }
};

const replayUnappliedEffects = async (
  services: Services,
  current: typeof event.$inferSelect
) => {
  const receipts = await services.db
    .select({ id: integrationReceipt.id, effects: integrationReceipt.effects })
    .from(integrationReceipt)
    .where(
      and(
        eq(integrationReceipt.eventId, current.id),
        isNull(integrationReceipt.effectsAppliedAt)
      )
    );
  for (const receipt of receipts) {
    // oxlint-disable-next-line no-await-in-loop -- rare repair path, in commit order
    await applyEffects(services, current, receipt.id, receipt.effects);
  }
};

/**
 * Tuning trials only: plans an event's whole reporting set as if the event were new, under a
 * variant effort, and returns the plan with its validation errors. Nothing is written.
 */
export const replanEvent = async (
  services: Services,
  eventId: string,
  trial: { effort?: Effort; promptTag?: string }
) => {
  const { db } = services;
  const [current] = await db
    .select()
    .from(event)
    .where(eq(event.id, eventId))
    .limit(1);
  if (!current) {
    throw new Error(`Event ${eventId} does not exist`);
  }
  const placements = await db
    .select({
      documentId: eventDocument.documentId,
      occurrenceKey: eventDocument.occurrenceKey,
    })
    .from(eventDocument)
    .where(eq(eventDocument.eventId, eventId));
  const incoming = await loadIncoming(
    services,
    eventId,
    placements.map((p) => ({
      ...p,
      eventId,
      impact: current.impact,
      lowConfidence: false,
      background: false,
    })),
    { includeIntegrated: true }
  );
  const related = await loadRelated(services, current);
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
      understanding: [],
      topics: [],
    },
    claims: [],
    documents: toPromptDocuments(incoming),
    related,
  };
  const plan = await planOnce(
    services,
    eventId,
    buildIntegratePrompt(input),
    trial
  );
  if (typeof plan === "string") {
    return { documents: incoming.length, plan: null, errors: [plan] };
  }
  const errors = validatePlan(plan, {
    eventId,
    existingClaimIds: new Set<string>(),
    incomingClaimRefs: new Set(
      incoming.flatMap((item) => item.claims.map((c) => `${item.ref}/${c.key}`))
    ),
    relatedEventIds: new Set(related.map((r) => r.id)),
    isNew: true,
  });
  return {
    documents: incoming.length,
    incomingClaims: incoming.reduce((n, i) => n + i.claims.length, 0),
    plan,
    errors,
  };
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
  await replayUnappliedEffects(services, current);
  const incoming = await loadIncoming(services, eventId, items);
  if (incoming.length === 0) {
    return { applied: false, material: false, touchedClaimIds: [] };
  }
  const keys = incoming.map((i) => `${i.doc.id}/${i.occurrenceKey}`).toSorted();
  const receiptId = await sha256(
    `${eventId}|${keys.join(",")}|${PLAN_VERSION}`
  );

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
    // Prompt size stays bounded on long-running events: the best-attested claims are shown.
    claims: existingClaims
      .toSorted((x, y) => y.assertions - x.assertions)
      .slice(0, MAX_PROMPT_CLAIMS),
    documents: toPromptDocuments(incoming),
    related,
  };
  const planned = await planFor(services, input, incoming, related);
  const { fallback, errors } = planned;
  const plan: WritePlan = items.some((item) => item.lowConfidence)
    ? {
        ...planned.plan,
        event: { ...planned.plan.event, boundary_confidence: "low" },
      }
    : planned.plan;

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
  const { statements, effects } = await buildWrite(ctx);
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

  await applyEffects(services, current, receiptId, effects);
  return {
    applied: true,
    material: effects.material,
    touchedClaimIds: effects.touchedClaimIds,
  };
};
