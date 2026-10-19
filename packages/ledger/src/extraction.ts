import {
  claimModalities,
  entityTypes,
  eventEntityRoles,
  highImpactKinds,
  stances,
  timePrecisions,
} from "@world-ledger/db/schema/ledger";
import { z } from "zod";

import { occurrenceTypes } from "./taxonomy";

export const quantityBounds = [
  "exact",
  "about",
  "at_least",
  "at_most",
] as const;
export const rivalKinds = ["contradicts", "competes"] as const;

export const EXTRACTION_SCHEMA_VERSION = "extraction-2";

const [firstType, ...otherTypes] = occurrenceTypes;
if (!firstType) {
  throw new Error("Taxonomy is empty");
}

export const extractionSchema = z.object({
  mentions: z.array(
    z.object({
      key: z.string(),
      surface: z.string(),
      // The known entity (§6.3) this mention is, or null.
      entity: z.string().nullable(),
      name: z.string(),
      type: z.enum(entityTypes),
      description: z.string(),
    })
  ),
  occurrences: z.array(
    z.object({
      key: z.string(),
      type: z.enum([firstType, ...otherTypes]),
      headline: z.string(),
      summary: z.string(),
      place: z.string().nullable(),
      country: z.string().nullable(),
      time_start: z.string(),
      time_end: z.string().nullable(),
      time_precision: z.enum(timePrecisions),
      // Planned or expected for a later date, not begun by publication.
      scheduled: z.boolean(),
      // Recalled to explain the news rather than reported as news.
      background: z.boolean(),
      // The occurrence this is a part, reaction or follow-up of; code folds it into that one.
      part_of: z.string().nullable(),
      participants: z.array(
        z.object({ mention: z.string(), role: z.enum(eventEntityRoles) })
      ),
    })
  ),
  claims: z.array(
    z.object({
      key: z.string(),
      occurrence: z.string(),
      proposition: z.string(),
      modality: z.enum(claimModalities),
      high_impact: z.enum(highImpactKinds).nullable(),
      // The proposition is the asserting party's own act or statement (trust rules-4).
      self_attested: z.boolean(),
      // What a reader needs to grasp the occurrence, as against supporting detail.
      central: z.boolean(),
      // The one number the claim turns on.
      quantity: z
        .object({
          value: z.number(),
          upper: z.number().nullable(),
          bound: z.enum(quantityBounds),
          measure: z.string(),
        })
        .nullable(),
      // An earlier claim of the same document this one contradicts or competes with.
      rival: z
        .object({ claim: z.string(), kind: z.enum(rivalKinds) })
        .nullable(),
      durable: z.boolean(),
      assertions: z.array(
        z.object({
          actor_mention: z.string().nullable(),
          actor_label: z.string(),
          relay_chain: z.array(z.string()),
          stance: z.enum(stances),
          span: z.string(),
          span_english: z.string().nullable(),
        })
      ),
    })
  ),
});

export type RawExtraction = z.infer<typeof extractionSchema>;
export type RawClaim = RawExtraction["claims"][number];
export type RawAssertion = RawClaim["assertions"][number];

export interface VerifiedAssertion extends Omit<RawAssertion, "span"> {
  span: string;
  span_start: number;
  span_end: number;
}

/** A claim with the time of the happening it is about, kept from its own occurrence. */
export interface TimedClaim extends RawClaim {
  time_start: string;
  time_precision: RawExtraction["occurrences"][number]["time_precision"];
}

export interface VerifiedClaim extends Omit<TimedClaim, "assertions"> {
  assertions: VerifiedAssertion[];
}

export interface VerifiedExtraction extends Omit<RawExtraction, "claims"> {
  claims: VerifiedClaim[];
}

export interface VerificationReport {
  extraction: VerifiedExtraction;
  spansTotal: number;
  spansDropped: number;
  droppedSpans: string[];
}

const ISO_COUNTRY = /^[A-Z]{2}$/u;
const MAX_PART_DEPTH = 8;

type RawOccurrence = RawExtraction["occurrences"][number];

/**
 * The happening an occurrence belongs to, following part_of while it names a known
 * occurrence of the same kind: news folds into news and background into background, so a
 * recalled earlier happening never absorbs the news, nor the news a past event.
 */
const rootOf = (
  o: RawOccurrence,
  byKey: Map<string, RawOccurrence>
): RawOccurrence => {
  let current = o;
  const visited = new Set([o.key]);
  for (let depth = 0; depth < MAX_PART_DEPTH; depth += 1) {
    const parent = current.part_of ? byKey.get(current.part_of) : undefined;
    if (!parent || parent.background !== o.background) {
      return current;
    }
    // A cycle names no happening to fold into.
    if (visited.has(parent.key)) {
      return o;
    }
    visited.add(parent.key);
    current = parent;
  }
  return current;
};

export interface FoldedExtraction extends Omit<RawExtraction, "claims"> {
  claims: TimedClaim[];
}

/**
 * Folds parts, reactions and follow-ups into the happening a reader follows (§6.3). Each claim
 * keeps the time of the occurrence it was extracted under, so Saturday's interception and
 * Sunday's stay apart inside one campaign.
 */
export const foldParts = (raw: RawExtraction): FoldedExtraction => {
  const byKey = new Map(raw.occurrences.map((o) => [o.key, o]));
  const root = new Map(raw.occurrences.map((o) => [o.key, rootOf(o, byKey)]));
  const occurrences = raw.occurrences
    .filter((o) => root.get(o.key) === o)
    .map((o) => {
      const parts = raw.occurrences.filter((x) => root.get(x.key) === o);
      const seen = new Set<string>();
      const participants = parts
        .flatMap((x) => x.participants)
        .filter((p) => {
          const key = `${p.mention}|${p.role}`;
          const fresh = !seen.has(key);
          seen.add(key);
          return fresh;
        });
      return { ...o, part_of: null, participants };
    });
  // A claim under an unknown occurrence is dropped at verification, which counts its spans.
  const claims = raw.claims.map((c): TimedClaim => {
    const own = byKey.get(c.occurrence);
    return {
      ...c,
      occurrence: root.get(c.occurrence)?.key ?? c.occurrence,
      time_start: own?.time_start ?? "",
      time_precision: own?.time_precision ?? "day",
    };
  });
  return { ...raw, occurrences, claims };
};

// Applies the code-side guarantees: verbatim spans, known references, valid countries.
export const verifyExtraction = (
  unfolded: RawExtraction,
  verify: (span: string) => { start: number; end: number; text: string } | null
): VerificationReport => {
  const raw = foldParts(unfolded);
  const mentionKeys = new Set(raw.mentions.map((m) => m.key));
  const occurrenceKeys = new Set(raw.occurrences.map((o) => o.key));
  let spansTotal = 0;
  const droppedSpans: string[] = [];

  const claims: VerifiedClaim[] = [];
  for (const rawClaim of raw.claims) {
    if (occurrenceKeys.has(rawClaim.occurrence)) {
      const assertions: VerifiedAssertion[] = [];
      for (const rawAssertion of rawClaim.assertions) {
        spansTotal += 1;
        const verified = verify(rawAssertion.span);
        if (verified) {
          assertions.push({
            ...rawAssertion,
            actor_mention:
              rawAssertion.actor_mention &&
              mentionKeys.has(rawAssertion.actor_mention)
                ? rawAssertion.actor_mention
                : null,
            span: verified.text,
            span_start: verified.start,
            span_end: verified.end,
          });
        } else {
          droppedSpans.push(rawAssertion.span);
        }
      }
      if (assertions.length > 0) {
        claims.push({ ...rawClaim, assertions });
      }
    } else {
      spansTotal += rawClaim.assertions.length;
      droppedSpans.push(...rawClaim.assertions.map((a) => a.span));
    }
  }

  const occurrencesWithClaims = new Set(claims.map((c) => c.occurrence));
  const occurrences = raw.occurrences
    .filter((o) => occurrencesWithClaims.has(o.key))
    .map((o) => ({
      ...o,
      country: o.country && ISO_COUNTRY.test(o.country) ? o.country : null,
      participants: o.participants.filter((p) => mentionKeys.has(p.mention)),
    }));

  return {
    extraction: { mentions: raw.mentions, occurrences, claims },
    spansTotal,
    spansDropped: droppedSpans.length,
    droppedSpans,
  };
};
