import type { VerifiedExtraction } from "@world-ledger/ledger/extraction";
import { matchSchema } from "@world-ledger/ledger/stages";
import { stageConfig } from "@world-ledger/llm/config";
import type { Effort } from "@world-ledger/llm/config";
import {
  MATCH_PROMPT_VERSION,
  MATCH_SYSTEM,
  buildMatchPrompt,
} from "@world-ledger/llm/prompts/match";

import type { Services } from "../services";
import {
  findEventCandidates,
  loadEventCandidates,
  occurrenceForMatch,
} from "./candidates";
import type { LoadedDocument } from "./document";
import type { MentionResolution } from "./resolve";

export interface OccurrenceDecision {
  occurrence: string;
  action: "attach" | "create";
  eventId: string | null;
  confidence: "low" | "medium" | "high";
  alternativeEventId: string | null;
  reason: string;
  candidateIds: string[];
}

// Retrieval needs the main participants only; also bounds the `in (...)` lists built from them.
const MAX_PARTICIPANTS = 30;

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

export const matchOccurrences = async (
  services: Services,
  doc: LoadedDocument,
  extraction: VerifiedExtraction,
  resolution: MentionResolution
): Promise<OccurrenceDecision[]> => {
  const publishedAt = doc.publishedAt ?? new Date();
  const withCandidates = await Promise.all(
    extraction.occurrences.map(async (o) => {
      const ids = await findEventCandidates(
        services,
        extraction,
        o,
        participantEntityIds(extraction, o.key, resolution),
        publishedAt
      );
      return {
        occurrence: o,
        candidates: await loadEventCandidates(services, ids),
      };
    })
  );

  // With no candidates anywhere there is nothing to decide.
  if (withCandidates.every((entry) => entry.candidates.length === 0)) {
    return withCandidates.map(({ occurrence }) => ({
      occurrence: occurrence.key,
      action: "create",
      eventId: null,
      confidence: "high",
      alternativeEventId: null,
      reason: "No candidate events",
      candidateIds: [],
    }));
  }

  const decide = (effort?: Effort) =>
    services.llm.run({
      stage: "match",
      promptVersion: MATCH_PROMPT_VERSION,
      system: MATCH_SYSTEM,
      prompt: buildMatchPrompt({
        sourceName: doc.sourceName,
        publishedAt: doc.publishedAt,
        occurrences: withCandidates.map(({ occurrence, candidates }) => ({
          occurrence: occurrenceForMatch(extraction, occurrence),
          candidates,
        })),
      }),
      schema: matchSchema,
      refId: doc.id,
      effort,
    });
  let { decisions } = await decide();
  // A placement the model itself finds ambiguous gets a second, deeper look (§6.9).
  const { escalatedEffort } = stageConfig.match;
  if (escalatedEffort && decisions.some((d) => d.confidence === "low")) {
    ({ decisions } = await decide(escalatedEffort));
  }

  return withCandidates.map(({ occurrence, candidates }) => {
    const candidateIds = candidates.map((c) => c.id);
    const decision = decisions.find((d) => d.occurrence === occurrence.key);
    const valid =
      decision?.action === "attach" &&
      decision.event_id !== null &&
      candidateIds.includes(decision.event_id);
    const alternative =
      decision?.alternative_event_id &&
      candidateIds.includes(decision.alternative_event_id)
        ? decision.alternative_event_id
        : null;
    return {
      occurrence: occurrence.key,
      action: valid ? "attach" : "create",
      eventId: valid ? (decision?.event_id ?? null) : null,
      confidence: decision?.confidence ?? "low",
      alternativeEventId: alternative,
      reason: decision?.reason ?? "No decision returned",
      candidateIds,
    };
  });
};
