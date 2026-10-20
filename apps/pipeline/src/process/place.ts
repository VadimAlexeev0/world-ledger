import {
  assertion,
  claim,
  eventDocument,
} from "@world-ledger/db/schema/ledger";
import {
  claimTimeOf,
  formatClaimTime,
  timesApart,
} from "@world-ledger/ledger/claim-time";
import type { ClaimTime } from "@world-ledger/ledger/claim-time";
import type { VerifiedExtraction } from "@world-ledger/ledger/extraction";
import { placementSchema } from "@world-ledger/ledger/stages";
import type { Placement } from "@world-ledger/ledger/stages";
import type { Effort } from "@world-ledger/llm/config";
import {
  PLACE_PROMPT_VERSION,
  PLACE_SYSTEM,
  buildPlacePrompt,
  formatPlaceCandidate,
} from "@world-ledger/llm/prompts/place";
import type { PlaceOccurrence } from "@world-ledger/llm/prompts/place";
import { defineTool } from "@world-ledger/llm/tools";
import type { LlmTool } from "@world-ledger/llm/tools";
import { and, desc, eq, inArray, isNull, ne, sql } from "drizzle-orm";
import { z } from "zod";

import type { Services } from "../services";
import {
  findEventCandidates,
  loadEventCandidates,
  occurrenceForMatch,
  participantEntityIds,
} from "./candidates";
import type { LoadedDocument } from "./document";
import { searchLedgerTool } from "./ledger-search";
import type { MentionResolution } from "./resolve";

// Existing claims shown per candidate event, most backed first.
const CLAIMS_PER_EVENT = 40;
// Characters per placement call: a roundup of many happenings is placed in several calls.
const PLACE_PROMPT_BUDGET = 80_000;
// Search, then read what it found: each round is a request, and a roundup places in several calls.
const PLACE_TOOL_ROUNDS = 2;
const MAX_READ_EVENTS = 4;

export type PlacedOccurrence = Placement["occurrences"][number];

// Candidates keep each claim's time for the code-side check on what placement links.
type PlaceCandidate = PlaceOccurrence["candidates"][number];

type TimedCandidate = Omit<PlaceCandidate, "claims"> & {
  claims: (PlaceCandidate["claims"][number] & { time: ClaimTime })[];
};

interface TimedPlaceOccurrence extends PlaceOccurrence {
  candidates: TimedCandidate[];
}

export interface PlaceOptions {
  // Trials replay a placed document: what only it backs is hidden, as if it arrived now.
  excludeDocument?: string;
  effort?: Effort;
  promptTag?: string;
}

const extractedTime = (c: VerifiedExtraction["claims"][number]): ClaimTime =>
  claimTimeOf(c.time_start || null, c.time_precision);

/** Candidate events with the claims they hold, most backed first, each with its time. */
const withClaims = async (
  services: Services,
  ids: string[],
  exclude: string | undefined
): Promise<TimedCandidate[]> => {
  const { db } = services;
  const candidates = await loadEventCandidates(services, ids);
  const otherDocuments = exclude
    ? sql`exists (select 1 from ${assertion} where ${assertion.claimId} = ${claim.id} and ${assertion.documentId} != ${exclude})`
    : undefined;
  return await Promise.all(
    candidates.map(async (c) => {
      const rows = await db
        .select({
          id: claim.id,
          proposition: claim.proposition,
          timeStart: claim.timeStart,
          timePrecision: claim.timePrecision,
        })
        .from(claim)
        .where(
          and(
            eq(claim.eventId, c.id),
            isNull(claim.supersededBy),
            otherDocuments
          )
        )
        .orderBy(desc(claim.assertionCount))
        .limit(CLAIMS_PER_EVENT);
      return {
        ...c,
        claims: rows.map((x) => ({
          id: x.id,
          proposition: x.proposition,
          when: formatClaimTime(x),
          time: { timeStart: x.timeStart, timePrecision: x.timePrecision },
        })),
      };
    })
  );
};

const candidatesFor = async (
  services: Services,
  extraction: VerifiedExtraction,
  o: VerifiedExtraction["occurrences"][number],
  resolution: MentionResolution,
  publishedAt: Date,
  exclude: string | undefined
): Promise<TimedPlaceOccurrence> => {
  const { db } = services;
  let ids = await findEventCandidates(
    services,
    extraction,
    o,
    participantEntityIds(extraction, o.key, resolution),
    publishedAt
  );
  if (exclude && ids.length > 0) {
    const backed = await db
      .selectDistinct({ eventId: eventDocument.eventId })
      .from(eventDocument)
      .where(
        and(
          inArray(eventDocument.eventId, ids),
          ne(eventDocument.documentId, exclude)
        )
      );
    const visible = new Set(backed.map((r) => r.eventId));
    ids = ids.filter((id) => visible.has(id));
  }
  return {
    occurrence: occurrenceForMatch(extraction, o),
    claims: extraction.claims
      .filter((c) => c.occurrence === o.key)
      .map((c) => ({
        key: c.key,
        proposition: c.proposition,
        when: formatClaimTime(extractedTime(c)),
      })),
    candidates: await withClaims(services, ids, exclude),
  };
};

/**
 * Opens events a search found, as candidates show them: an event read this way can be chosen
 * like a candidate, and its claims linked, since the model has seen them.
 */
const readEventTool = (
  services: Services,
  exclude: string | undefined,
  read: Map<string, TimedCandidate>
): LlmTool =>
  defineTool({
    name: "read_event",
    description:
      "Open ledger events by ID, as the candidates show them: title, time, place, entities, understanding and claims with their IDs. An event you open can be chosen for an occurrence like a candidate, and its claims linked.",
    schema: z.object({
      ids: z
        .array(z.string())
        .min(1)
        .max(MAX_READ_EVENTS)
        .describe("Event IDs, like ev_…"),
    }),
    run: async ({ ids }) => {
      const events = await withClaims(services, ids, exclude);
      for (const e of events) {
        read.set(e.id, e);
      }
      const missing = ids.filter((id) => !events.some((e) => e.id === id));
      return [
        ...events.map(formatPlaceCandidate),
        ...missing.map((id) => `No open event ${id}: it may have been merged.`),
      ].join("\n");
    },
  });

const created = (
  o: PlaceOccurrence,
  impact: PlacedOccurrence["impact"],
  reason: string
): PlacedOccurrence => ({
  key: o.occurrence.key,
  action: "create",
  event_id: null,
  confidence: "high",
  alternative_event_id: null,
  reason,
  impact,
  claims: o.claims.map((c) => ({ key: c.key, same_as: null, relation: null })),
  material: false,
  headline: null,
});

export interface DocumentPlacement {
  occurrences: PlaceOccurrence[];
  placed: PlacedOccurrence[];
  // When candidates were read: events created after it were not seen (§6.5).
  seenAt: number;
}

/**
 * Places every occurrence of a document and links each of its claims in as few calls as fit the
 * prompt budget (§6.5). Occurrences without candidates ride along in a call for their impact, and
 * are created at the triage impact when no call is made. Decisions that name an event or claim
 * outside the prompt are corrected to create and new.
 */
export const placeDocument = async (
  services: Services,
  doc: LoadedDocument,
  extraction: VerifiedExtraction,
  resolution: MentionResolution,
  { excludeDocument, effort, promptTag }: PlaceOptions = {}
): Promise<DocumentPlacement> => {
  const seenAt = Date.now();
  const impact = doc.triage?.impact ?? "medium";
  const publishedAt = doc.publishedAt ?? new Date();
  const occurrences = await Promise.all(
    extraction.occurrences.map((o) =>
      candidatesFor(
        services,
        extraction,
        o,
        resolution,
        publishedAt,
        excludeDocument
      )
    )
  );
  const promptFor = (group: PlaceOccurrence[]) =>
    buildPlacePrompt({
      sourceName: doc.sourceName,
      publishedAt: doc.publishedAt,
      occurrences: group,
    });
  const groups: PlaceOccurrence[][] = [];
  const add = (o: PlaceOccurrence, opensGroup: boolean) => {
    const last = groups.at(-1);
    if (last && promptFor([...last, o]).length <= PLACE_PROMPT_BUDGET) {
      last.push(o);
    } else if (opensGroup) {
      groups.push([o]);
    }
  };
  for (const o of occurrences) {
    if (o.candidates.length > 0) {
      add(o, true);
    }
  }
  for (const o of occurrences) {
    if (o.candidates.length === 0) {
      add(o, false);
    }
  }
  const read = new Map<string, TimedCandidate>();
  const tools = [
    searchLedgerTool(services, { excludeDocument }),
    readEventTool(services, excludeDocument, read),
  ];
  const decide = async (group: PlaceOccurrence[]) => {
    const [firstOccurrence, ...otherOccurrences] = group.map(
      (o) => o.occurrence.key
    );
    const [firstClaim, ...otherClaims] = group.flatMap((o) =>
      o.claims.map((c) => c.key)
    );
    if (!(firstOccurrence && firstClaim)) {
      return [];
    }
    const output = await services.llm.run({
      stage: "place",
      promptVersion: promptTag
        ? `${PLACE_PROMPT_VERSION}+${promptTag}`
        : PLACE_PROMPT_VERSION,
      system: PLACE_SYSTEM,
      prompt: promptFor(group),
      schema: placementSchema(
        [firstOccurrence, ...otherOccurrences],
        [firstClaim, ...otherClaims]
      ),
      refId: doc.id,
      effort,
      tools,
      toolRounds: PLACE_TOOL_ROUNDS,
    });
    return output.occurrences;
  };
  const decidedGroups = await Promise.all(groups.map(decide));
  const decided = decidedGroups.flat();
  const placed = occurrences.map((o): PlacedOccurrence => {
    const decision = decided.find((d) => d.key === o.occurrence.key);
    // An event the model opened joins the occurrence's candidates, so later stages know it was seen.
    const opened = decision?.event_id ? read.get(decision.event_id) : undefined;
    if (opened && !o.candidates.some((c) => c.id === opened.id)) {
      o.candidates.push(opened);
    }
    const event = o.candidates.find((c) => c.id === decision?.event_id);
    if (!(decision && decision.action === "attach" && event)) {
      return created(
        o,
        decision?.impact ?? impact,
        decision?.reason ??
          (o.candidates.length > 0
            ? "No decision returned"
            : "No candidate events")
      );
    }
    const timeOf = new Map(event.claims.map((c) => [c.id, c.time]));
    // Code holds the line on time: claims about different days never join or rival (§6.5).
    const known = (key: string, id: string | null | undefined) => {
      const existing = id ? timeOf.get(id) : undefined;
      const incoming = extraction.claims.find((c) => c.key === key);
      if (!(id && existing && incoming)) {
        return null;
      }
      return timesApart(existing, extractedTime(incoming)) ? null : id;
    };
    return {
      ...decision,
      alternative_event_id: o.candidates.some(
        (c) => c.id === decision.alternative_event_id
      )
        ? decision.alternative_event_id
        : null,
      claims: o.claims.map((c) => {
        const link = decision.claims.find((x) => x.key === c.key);
        const relatedId = known(c.key, link?.relation?.claim_id);
        return {
          key: c.key,
          same_as: known(c.key, link?.same_as),
          relation:
            link?.relation && relatedId
              ? { kind: link.relation.kind, claim_id: relatedId }
              : null,
        };
      }),
      headline: decision.material ? decision.headline : null,
    };
  });
  return { occurrences, placed, seenAt };
};
