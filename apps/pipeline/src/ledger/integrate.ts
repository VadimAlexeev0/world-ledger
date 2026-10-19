import { chunk } from "@world-ledger/db/limits";
import { document, source } from "@world-ledger/db/schema/ingest";
import {
  assertion,
  claim,
  claimRelation,
  event,
  eventDocument,
  eventUpdate,
  extraction,
  integrationReceipt,
  mention,
} from "@world-ledger/db/schema/ledger";
import type {
  IntegrationEffects,
  RelayHop,
  timePrecisions,
} from "@world-ledger/db/schema/ledger";
import {
  claimTimeOf,
  formatClaimTime,
  timesApart,
} from "@world-ledger/ledger/claim-time";
import type { ClaimTime } from "@world-ledger/ledger/claim-time";
import type {
  VerifiedClaim,
  VerifiedExtraction,
} from "@world-ledger/ledger/extraction";
import { newId } from "@world-ledger/ledger/ids";
import { PLAN_VERSION, isNewRef } from "@world-ledger/ledger/plan";
import type { WritePlan } from "@world-ledger/ledger/plan";
import { linkSchema } from "@world-ledger/ledger/stages";
import type { Link } from "@world-ledger/ledger/stages";
import { ANONYMOUS_ACTOR } from "@world-ledger/ledger/trust";
import { LlmOutputError } from "@world-ledger/llm/client";
import {
  LINK_PROMPT_VERSION,
  LINK_SYSTEM,
  buildLinkPrompt,
} from "@world-ledger/llm/prompts/link";
import { LlmRefusalError } from "@world-ledger/llm/refusal-error";
import { and, eq, inArray, isNull, sql } from "drizzle-orm";
import type { BatchItem } from "drizzle-orm/batch";

import { sha256 } from "../ingest/url";
import { addMarker } from "../markers";
import { EUROPE } from "../placement";
import type { Services } from "../services";
import { ASSESS_SETTLE_SECONDS, enqueueTasks } from "../tasks/messages";
import { eventOriginGroups } from "./counts";
import type { PendingItem } from "./rpc";
import { buildPlan, unlinkedClaims } from "./write-plan";
import type { PlanInput, Relink } from "./write-plan";

const VECTOR_TASK_RECORDS = 50;
// Claims added this long before placement looked may still have been missed by it.
const RELINK_MARGIN_MS = 30_000;
const RELINK_EVENT_CLAIMS = 80;
const RELINK_NEW_CLAIMS = 120;

interface IncomingContext extends PlanInput {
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
}

// Only placements not yet integrated: a replayed or re-enqueued item is a no-op (single writer per event).
const loadIncoming = async (
  { db }: Services,
  eventId: string,
  pending: PendingItem[]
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
        isNull(eventDocument.integratedAt)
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
        ref: `d${index + 1}`,
        doc,
        documentId: doc.id,
        sourceName: doc.sourceName,
        occurrenceKey: item.occurrenceKey,
        occurrenceSummary: occurrence.summary,
        // Extractions before extract-14 carry no headline or scheduled flag.
        occurrenceHeadline: occurrence.headline || occurrence.summary,
        background: item.background,
        scheduled: occurrence.scheduled === true,
        impact: item.impact,
        lowConfidence: item.lowConfidence,
        links: item.links,
        seenAt: item.seenAt,
        material: item.material,
        headline: item.headline,
        claims: output.claims.filter(
          (c) => c.occurrence === item.occurrenceKey
        ),
      },
    ];
  });
};

// Extractions before extract-11 carry no claim time.
const incomingTime = (c: VerifiedClaim): ClaimTime =>
  claimTimeOf(c.time_start || null, c.time_precision);

const loadExistingClaims = ({ db }: Services, eventId: string) =>
  db
    .select({
      id: claim.id,
      proposition: claim.proposition,
      createdAt: claim.createdAt,
      timeStart: claim.timeStart,
      timePrecision: claim.timePrecision,
    })
    .from(claim)
    .where(and(eq(claim.eventId, eventId), isNull(claim.supersededBy)));

type ExistingClaim = Awaited<ReturnType<typeof loadExistingClaims>>[number];

/**
 * Placement compared each report with the event as it stood when the report was placed. Reports
 * placed in parallel never saw each other's claims, so those alone are compared here, in one small
 * call; without contention no call is made. Failure leaves the claims new and is flagged.
 */
const relinkClaims = async (
  services: Services,
  current: typeof event.$inferSelect,
  incoming: IncomingContext[],
  existing: ExistingClaim[]
): Promise<{ relinks: Map<string, Relink>; errors: string[] | null }> => {
  const none = { relinks: new Map<string, Relink>(), errors: null };
  const existingIds = new Set(existing.map((c) => c.id));
  const unlinked = unlinkedClaims(incoming, existingIds).slice(
    0,
    RELINK_NEW_CLAIMS
  );
  const [first, ...rest] = unlinked.map((u) => u.ref);
  if (!first) {
    return none;
  }
  const seenAt = Math.min(...unlinked.map((u) => u.input.seenAt));
  const unseen = existing
    .filter((c) => c.createdAt.getTime() > seenAt - RELINK_MARGIN_MS)
    .toSorted((a, b) => b.createdAt.getTime() - a.createdAt.getTime())
    .slice(0, RELINK_EVENT_CLAIMS);
  const documents = new Set(unlinked.map((u) => u.input.documentId));
  if (unseen.length === 0 && documents.size < 2) {
    return none;
  }
  let output: Link;
  try {
    output = await services.llm.run({
      stage: "link",
      promptVersion: LINK_PROMPT_VERSION,
      system: LINK_SYSTEM,
      prompt: buildLinkPrompt({
        eventTitle: current.title,
        eventClaims: unseen.map((c) => ({
          id: c.id,
          proposition: c.proposition,
          when: formatClaimTime(c),
        })),
        newClaims: unlinked.map((u) => ({
          ref: u.ref,
          source: u.input.sourceName,
          proposition: u.c.proposition,
          when: formatClaimTime(incomingTime(u.c)),
        })),
      }),
      schema: linkSchema([first, ...rest]),
      refId: current.id,
    });
  } catch (error) {
    if (error instanceof LlmRefusalError || error instanceof LlmOutputError) {
      return { relinks: new Map(), errors: [error.message] };
    }
    throw error;
  }
  const order = new Map(unlinked.map((u, i) => [u.ref, i]));
  const documentOf = new Map(unlinked.map((u) => [u.ref, u.input.documentId]));
  // Code holds the line on time: claims about different days never join or rival (§6.5).
  const timeOf = new Map<string, ClaimTime>([
    ...existing.map((c): [string, ClaimTime] => [c.id, c]),
    ...unlinked.map((u): [string, ClaimTime] => [u.ref, incomingTime(u.c)]),
  ]);
  const sameTime = (ref: string, other: string) => {
    const a = timeOf.get(ref);
    const b = timeOf.get(other);
    return !(a && b && timesApart(a, b));
  };
  // A new claim joins an event claim, or one listed before it from another document.
  const joinable = (ref: string, sameAs: string) =>
    sameTime(ref, sameAs) &&
    (existingIds.has(sameAs) ||
      ((order.get(sameAs) ?? Number.POSITIVE_INFINITY) <
        (order.get(ref) ?? 0) &&
        documentOf.get(sameAs) !== documentOf.get(ref)));
  const relinks = new Map<string, Relink>();
  for (const link of output.claims) {
    if (order.has(link.ref)) {
      relinks.set(link.ref, {
        sameAs:
          link.same_as && joinable(link.ref, link.same_as)
            ? link.same_as
            : null,
        relation:
          link.relation &&
          existingIds.has(link.relation.claim_id) &&
          sameTime(link.ref, link.relation.claim_id)
            ? { kind: link.relation.kind, claimId: link.relation.claim_id }
            : null,
      });
    }
  }
  return { relinks, errors: null };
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
  // A material change on an event in the stream: its account is due a rewrite.
  narrate: boolean;
  // New claims went to assessment: the rewrite waits for their labels.
  assessing: boolean;
  touchedClaimIds: string[];
}

interface WriteContext {
  services: Services;
  current: typeof event.$inferSelect;
  incoming: IncomingContext[];
  isFirst: boolean;
  plan: WritePlan;
  linkErrors: string[] | null;
  receiptId: string;
}

interface Write {
  statements: BatchItem<"sqlite">[];
  effects: IntegrationEffects;
  background: boolean;
}

// The outlet's own voice, named generically ("the outlet"): filed under the outlet itself.
const OUTLET_PLACEHOLDER =
  /^(?:the )?(?:outlet|source|report|article|document|newspaper)$/iu;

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
      actorLabel: OUTLET_PLACEHOLDER.test(a.actor_label.trim())
        ? doc.sourceName
        : a.actor_label,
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

const claimTime = (planClaim: {
  time_start: string | null;
  time_precision: (typeof timePrecisions)[number] | null;
}): ClaimTime => claimTimeOf(planClaim.time_start, planClaim.time_precision);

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
          selfAttested: planClaim.self_attested,
          central: planClaim.central,
          quantity: planClaim.quantity,
          ...claimTime(planClaim),
        })
      );
      if (planClaim.durable) {
        newDurable.push(id);
      }
    } else if (planClaim.central || planClaim.quantity) {
      // A claim becomes central once any report leads with it, and keeps the first figure given.
      statements.push(
        db.run(sql`update claim set
          central = central or ${planClaim.central ? 1 : 0},
          quantity = coalesce(quantity, ${planClaim.quantity ? JSON.stringify(planClaim.quantity) : null})
          where id = ${id}`)
      );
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

const updateKind = (
  isFirst: boolean,
  escalated: boolean,
  planned: WritePlan["update"]["kind"]
) => {
  if (isFirst) {
    return "created";
  }
  // New claims outrank the escalation as the headline kind; repeat coverage does not.
  return escalated && planned === "context" ? "materiality" : planned;
};

// Background recaps and previews enrich the record quietly: an event known only from recaps stays
// out of the stream, and one known only from previews waits in Coming up, until news reporting
// reaches it. On a news event they count only when placement finds them material.
export const streamStatus = (s: {
  wasBackground: boolean;
  wasScheduled: boolean;
  isFirst: boolean;
  newsArrived: boolean;
  planned: boolean;
}) => {
  const background = s.wasBackground && !s.newsArrived;
  const scheduled = s.wasScheduled && !s.newsArrived;
  const firstNews =
    s.newsArrived && (s.isFirst || s.wasBackground || s.wasScheduled);
  return {
    background,
    scheduled,
    material: !(background || scheduled) && (firstNews || s.planned),
  };
};

// Turns the plan into one transaction; the receipt goes first so a replay rolls it all back.
const buildWrite = async (ctx: WriteContext): Promise<Write> => {
  const { services, current, incoming, isFirst, plan, linkErrors, receiptId } =
    ctx;
  const { db } = services;
  const eventId = current.id;
  const claimIds = new Map<string, string>();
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
    touched.add(idOf(relation.other));
  }

  // An impact escalation is itself material news (§3 Event Update, kind materiality).
  const escalated = !isFirst && plan.event.impact !== current.impact;
  const { background, scheduled, material } = streamStatus({
    wasBackground: current.background,
    wasScheduled: current.scheduled,
    isFirst,
    newsArrived: incoming.some((item) => !(item.background || item.scheduled)),
    planned: plan.update.material,
  });
  statements.push(
    db
      .update(event)
      .set({
        impact: plan.event.impact,
        boundaryConfidence: plan.event.boundary_confidence,
        background,
        scheduled,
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
      origin_group_count = ${eventOriginGroups(eventId)}
      where id = ${eventId}`),
    db.insert(eventUpdate).values({
      id: newId("up"),
      eventId,
      kind: updateKind(isFirst, escalated, plan.update.kind),
      material,
      headline: plan.update.headline,
      detail: linkErrors ? { linkErrors } : null,
      claimIds: touchedIds,
      documentIds: incoming.map((i) => i.doc.id),
      createdAt: now,
    })
  );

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
    linkErrors,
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
  return { statements, effects, background };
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
  // Queue messages are capped in size, so claim records go in small groups.
  await enqueueTasks(
    env.TASK_QUEUE,
    chunk(claimRecords, VECTOR_TASK_RECORDS).map((records) => ({
      kind: "index_vectors" as const,
      index: "claim" as const,
      records,
    }))
  );
  if (effects.linkErrors) {
    await addMarker(db, {
      kind: "stage_failure",
      targetType: "event",
      targetId: eventId,
      message:
        "Claims placed in parallel could not be compared and were kept as new claims",
      detail: { errors: effects.linkErrors },
    });
  }
  await db
    .update(integrationReceipt)
    .set({ effectsAppliedAt: new Date() })
    .where(eq(integrationReceipt.id, receiptId));
  if (effects.material) {
    await env.FEED_HUB.getByName("global", EUROPE).ping();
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

/** Integrates pending reporting into one event via a code-built plan applied in one D1 batch. */
export const integrateEvent = async (
  services: Services,
  eventId: string,
  items: PendingItem[]
): Promise<IntegrationResult> => {
  const nothing = {
    applied: false,
    material: false,
    narrate: false,
    assessing: false,
    touchedClaimIds: [],
  };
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
    return nothing;
  }
  const keys = incoming.map((i) => `${i.doc.id}/${i.occurrenceKey}`).toSorted();
  const receiptId = await sha256(
    `${eventId}|${keys.join(",")}|${PLAN_VERSION}`
  );

  const existing = await loadExistingClaims(services, eventId);
  const { relinks, errors } = await relinkClaims(
    services,
    current,
    incoming,
    existing
  );
  const isFirst = existing.length === 0;
  const plan = buildPlan({
    current,
    isFirst,
    existingIds: new Set(existing.map((c) => c.id)),
    incoming,
    relinks,
  });
  const { statements, effects, background } = await buildWrite({
    services,
    current,
    incoming,
    isFirst,
    plan,
    linkErrors: errors,
    receiptId,
  });
  try {
    await db.batch(
      statements as [BatchItem<"sqlite">, ...BatchItem<"sqlite">[]]
    );
  } catch (error) {
    if (String(error).includes("integration_receipt.id")) {
      return nothing;
    }
    throw error;
  }

  await applyEffects(services, current, receiptId, effects);
  return {
    applied: true,
    material: effects.material,
    narrate: effects.material && !background,
    assessing: effects.newClaims.length > 0,
    touchedClaimIds: effects.touchedClaimIds,
  };
};
