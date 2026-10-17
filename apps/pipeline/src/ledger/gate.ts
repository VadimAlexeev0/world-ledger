import { event, eventEntity } from "@world-ledger/db/schema/ledger";
import type { VerifiedExtraction } from "@world-ledger/ledger/extraction";
import { newId } from "@world-ledger/ledger/ids";
import { gateSchema } from "@world-ledger/ledger/stages";
import { familyOf } from "@world-ledger/ledger/taxonomy";
import {
  GATE_SYSTEM,
  MATCH_PROMPT_VERSION,
  buildGatePrompt,
} from "@world-ledger/llm/prompts/match";
import { DurableObject } from "cloudflare:workers";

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

type Occurrence = VerifiedExtraction["occurrences"][number];

const TITLE_CHARS = 160;

const insertEvent = async (
  services: Services,
  request: CreateEventRequest,
  o: Occurrence
): Promise<string> => {
  const { db, env } = services;
  const id = newId("ev");
  const timeStart = parseOccurrenceTime(
    o.time_start,
    new Date(request.publishedAt)
  );
  const timeEnd = o.time_end
    ? parseOccurrenceTime(o.time_end, timeStart)
    : null;
  await db.insert(event).values({
    id,
    title: o.summary.slice(0, TITLE_CHARS),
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
  });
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

/** Rechecks recent events the matcher could not see, then redirects or creates. */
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
  const seen = new Set(request.seenCandidateIds);
  const recentEvents = await findRecentEvents(services, o, request.entityIds);
  const recentIds = recentEvents.filter((id) => !seen.has(id));
  const recent = await loadEventCandidates(services, recentIds);
  if (recent.length > 0) {
    const decision = await services.llm.run({
      stage: "gate",
      promptVersion: MATCH_PROMPT_VERSION,
      system: GATE_SYSTEM,
      prompt: buildGatePrompt({
        occurrence: occurrenceForMatch(request.extraction, o),
        recent,
      }),
      schema: gateSchema,
      refId: request.documentId,
    });
    if (
      decision.action === "attach" &&
      decision.event_id &&
      recentIds.includes(decision.event_id)
    ) {
      return {
        eventId: decision.event_id,
        created: false,
        reason: decision.reason,
      };
    }
  }
  return {
    eventId: await insertEvent(services, request, o),
    created: true,
    reason: "created",
  };
};

/** The single global writer for new events and theses (D25). */
export class CreationGate
  extends DurableObject<Env>
  implements CreationGateRpc
{
  // Outgoing fetches let requests interleave inside a Durable Object, so creation is chained explicitly.
  private tail: Promise<unknown> = Promise.resolve();

  private async serialize<T>(work: () => Promise<T>): Promise<T> {
    const previous = this.tail;
    const { promise, resolve } = Promise.withResolvers<null>();
    this.tail = promise;
    try {
      await previous;
      return await work();
    } finally {
      resolve(null);
    }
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
