import { event, eventEntity } from "@world-ledger/db/schema/ledger";
import type { VerifiedExtraction } from "@world-ledger/ledger/extraction";
import { gateSchema } from "@world-ledger/ledger/stages";
import { familyOf } from "@world-ledger/ledger/taxonomy";
import {
  GATE_PROMPT_VERSION,
  GATE_SYSTEM,
  buildGatePrompt,
} from "@world-ledger/llm/prompts/match";
import { DurableObject } from "cloudflare:workers";
import { eq } from "drizzle-orm";

import { sha256 } from "../ingest/url";
import { keyOfObjectName, ledgerEnv } from "../ledger-env";
import {
  findRecentEvents,
  loadEventCandidates,
  occurrenceForMatch,
  parseOccurrenceTime,
} from "../process/candidates";
import { createServices } from "../services";
import type { Services } from "../services";
import { createOrRedirectThesis } from "../tasks/thesis";
import { dateBucket, upsertVectors } from "../vectors";
import type {
  CreateEventRequest,
  CreateEventResult,
  CreateThesisRequest,
  CreationGateRpc,
} from "./rpc";
import { createSerializer } from "./serial";

type Occurrence = VerifiedExtraction["occurrences"][number];

const TITLE_CHARS = 160;
const EVENT_ID_HASH_CHARS = 24;
// Events created just before placement looked may not have been retrievable yet.
const SEEN_MARGIN_MS = 120_000;

// One occurrence of one document creates at most one event, however often its step is retried.
const eventIdFor = async (request: CreateEventRequest): Promise<string> => {
  const hash = await sha256(`${request.documentId}|${request.occurrenceKey}`);
  return `ev_${hash.slice(0, EVENT_ID_HASH_CHARS)}`;
};

const insertEvent = async (
  services: Services,
  request: CreateEventRequest,
  o: Occurrence,
  id: string
): Promise<string> => {
  const { db, env } = services;
  const timeStart = parseOccurrenceTime(
    o.time_start,
    new Date(request.publishedAt)
  );
  const timeEnd = o.time_end
    ? parseOccurrenceTime(o.time_end, timeStart)
    : null;
  await db
    .insert(event)
    .values({
      id,
      // Extractions before extract-14 carry no headline or scheduled flag.
      title: (o.headline || o.summary).slice(0, TITLE_CHARS),
      summary: o.summary,
      type: o.type,
      family: familyOf(o.type),
      placeName: o.place,
      country: o.country,
      timeStart,
      timeEnd,
      timePrecision: o.time_precision,
      impact: request.impact,
      boundaryConfidence: request.confidence,
      background: o.background === true,
      scheduled: o.scheduled === true,
    })
    .onConflictDoNothing();
  for (const { entityId, role } of request.roles) {
    // oxlint-disable-next-line no-await-in-loop -- few rows; D1 caps bound parameters per statement
    await db
      .insert(eventEntity)
      .values({ eventId: id, entityId, role })
      .onConflictDoNothing();
  }
  await upsertVectors(env.AI, env.EVENT_INDEX, [
    {
      id,
      text: o.summary,
      metadata: {
        date_bucket: dateBucket(timeStart),
        country: o.country ?? "",
        family: familyOf(o.type),
      },
    },
  ]);
  return id;
};

// A failed recheck must not block creation: placement already judged it new (D2).
const recheck = async (
  services: Services,
  request: CreateEventRequest,
  o: Occurrence,
  recent: Awaited<ReturnType<typeof loadEventCandidates>>
) => {
  try {
    return await services.llm.run({
      stage: "gate",
      promptVersion: GATE_PROMPT_VERSION,
      system: GATE_SYSTEM,
      prompt: buildGatePrompt({
        occurrence: occurrenceForMatch(request.extraction, o),
        recent,
      }),
      schema: gateSchema,
      refId: request.documentId,
    });
  } catch (error) {
    console.error("gate recheck failed", request.documentId, error);
    return null;
  }
};

/** Rechecks events created since placement looked, then redirects, keeps a tentative attach, or creates. */
export const createOrRedirect = async (
  services: Services,
  request: CreateEventRequest
): Promise<CreateEventResult> => {
  const o = request.extraction.occurrences.find(
    (x) => x.key === request.occurrenceKey
  );
  if (!o) {
    throw new Error(
      `Occurrence ${request.occurrenceKey} is not in the extraction`
    );
  }
  const id = await eventIdFor(request);
  const [already] = await services.db
    .select({ id: event.id })
    .from(event)
    .where(eq(event.id, id))
    .limit(1);
  if (already) {
    // A retry after the event was created: finish the idempotent side effects and return it.
    return {
      eventId: await insertEvent(services, request, o, id),
      created: true,
      reason: "created",
    };
  }
  const seen = new Set(request.seenCandidateIds);
  const recentEvents = await findRecentEvents(
    services,
    o,
    request.entityIds,
    new Date(request.publishedAt),
    new Date(request.seenAt - SEEN_MARGIN_MS)
  );
  const recentIds = recentEvents.filter((eventId) => !seen.has(eventId));
  const recent = await loadEventCandidates(services, recentIds);
  const decision =
    recent.length > 0 ? await recheck(services, request, o, recent) : null;
  if (
    decision?.action === "attach" &&
    decision.event_id &&
    recentIds.includes(decision.event_id)
  ) {
    return {
      eventId: decision.event_id,
      created: false,
      reason: decision.reason,
    };
  }
  if (request.attachTo) {
    return { eventId: request.attachTo, created: false, reason: "kept" };
  }
  return {
    eventId: await insertEvent(services, request, o, id),
    created: true,
    reason: "created",
  };
};

/** The single global writer for new events and theses (D25). */
export class CreationGate
  extends DurableObject<Env>
  implements CreationGateRpc
{
  private readonly serialize = createSerializer();

  // A version's objects are named under its key, so each one works on its own version's ledger.
  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, ledgerEnv(env, keyOfObjectName(ctx.id.name)));
  }

  createEvent(request: CreateEventRequest): Promise<CreateEventResult> {
    return this.serialize(() =>
      createOrRedirect(createServices(this.env), request)
    );
  }

  createThesis(
    request: CreateThesisRequest
  ): Promise<{ thesisId: string; created: boolean }> {
    return this.serialize(() =>
      createOrRedirectThesis(createServices(this.env), request)
    );
  }
}
