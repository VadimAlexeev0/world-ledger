import { escapeData } from "./escape";

export const MATCH_PROMPT_VERSION = "match-3";

export const MATCH_RULES = `An event in World Ledger is one real-world happening, or one developing situation, scoped at the level a reader follows it: "the strike on the Aram fuel depot", "the 2026 Velorian presidential election", "talks between Veloria and Kestria in Geneva". Every document that reports on the same happening must attach to the same event, whatever its language, outlet or angle, including outlets that dispute what happened. Reports of a different happening must not attach, even when the actors, place and topic are the same.

Attach when the occurrence is the same happening as a candidate event: same core action, compatible time and place, overlapping participants. A follow-up that adds information, a casualty update, a denial, a reaction or an official statement about the happening attaches to it.

An occurrence marked background is an earlier or ongoing happening the document recalls while reporting other news. It attaches to the event for that happening when a candidate is it, even when the recalled date is vaguer than the event's; otherwise it creates the past event.

Create when no candidate is that happening. A new strike on another day, a second round of talks, a retaliation, or a response that is itself a distinct happening (a sanctions package announced in response to an attack) is a new event, even though it is related; later stages link related events.

Confidence: high when the match or non-match is clear, medium when it is likely, low when you could reasonably go either way. When confidence is low and you attach, name the runner-up candidate in alternative_event_id; when you create with low confidence, name the closest candidate there.`;

export const MATCH_SYSTEM = `You decide which ledger event each occurrence from a news document belongs to.

${MATCH_RULES}

Use only event IDs from the candidate list. Set event_id to null when you create.`;

export const GATE_SYSTEM = `You are the creation gate of World Ledger. An earlier stage decided that an occurrence from a news document needs a new event, or attached it with low confidence to an older event. Before that decision stands, you check the occurrence against events created in the last hours, which the earlier stage could not see. Your purpose is to stop duplicate events when several documents about one happening arrive at once.

${MATCH_RULES}

If one of the recent events is the same happening, attach to it. Otherwise create, and the earlier decision stands. Use only event IDs from the list.`;

export interface EventCandidate {
  id: string;
  title: string;
  summary: string;
  type: string;
  place: string | null;
  country: string | null;
  timeStart: Date;
  timePrecision: string;
  entities: string[];
}

export interface OccurrenceForMatch {
  key: string;
  type: string;
  summary: string;
  place: string | null;
  country: string | null;
  timeStart: string;
  timePrecision: string;
  background: boolean;
  participants: string[];
  claims: string[];
}

const formatCandidate = (c: EventCandidate): string => `<event id="${c.id}">
title: ${escapeData(c.title)}
type: ${c.type}
when: ${c.timeStart.toISOString()} (${c.timePrecision})
where: ${escapeData([c.place, c.country].filter(Boolean).join(", ") || "unknown")}
entities: ${escapeData(c.entities.join(", ") || "none")}
understanding: ${escapeData(c.summary)}
</event>`;

export const formatOccurrence = (
  o: OccurrenceForMatch
): string => `<occurrence key="${o.key}"${o.background ? ' background="true"' : ""}>
type: ${o.type}
when: ${o.timeStart} (${o.timePrecision})
where: ${escapeData([o.place, o.country].filter(Boolean).join(", ") || "unknown")}
participants: ${escapeData(o.participants.join(", ") || "none")}
summary: ${escapeData(o.summary)}
claims:
${o.claims.map((claim) => `- ${escapeData(claim)}`).join("\n")}
</occurrence>`;

export const buildMatchPrompt = (input: {
  sourceName: string;
  publishedAt: Date | null;
  occurrences: {
    occurrence: OccurrenceForMatch;
    candidates: EventCandidate[];
  }[];
}): string => `<document_context>
<source>${escapeData(input.sourceName)}</source>
<published>${input.publishedAt?.toISOString() ?? "unknown"}</published>
</document_context>

${input.occurrences
  .map(
    ({ occurrence, candidates }) => `${formatOccurrence(occurrence)}
<candidates for="${occurrence.key}">
${candidates.length > 0 ? candidates.map(formatCandidate).join("\n") : "(no candidates)"}
</candidates>`
  )
  .join("\n\n")}

Decide each occurrence: attach to one of its candidates or create a new event.`;

export const buildGatePrompt = (input: {
  occurrence: OccurrenceForMatch;
  recent: EventCandidate[];
}): string => `${formatOccurrence(input.occurrence)}

<recent_events>
${input.recent.map(formatCandidate).join("\n")}
</recent_events>

Attach the occurrence to one of the recent events if it is the same happening, otherwise create.`;
