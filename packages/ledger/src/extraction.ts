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

export const EXTRACTION_SCHEMA_VERSION = "extraction-1";

const [firstType, ...otherTypes] = occurrenceTypes;
if (!firstType) {
  throw new Error("Taxonomy is empty");
}

export const extractionSchema = z.object({
  mentions: z.array(
    z.object({
      key: z.string(),
      surface: z.string(),
      name: z.string(),
      type: z.enum(entityTypes),
      description: z.string(),
    })
  ),
  occurrences: z.array(
    z.object({
      key: z.string(),
      type: z.enum([firstType, ...otherTypes]),
      summary: z.string(),
      place: z.string().nullable(),
      country: z.string().nullable(),
      time_start: z.string(),
      time_end: z.string().nullable(),
      time_precision: z.enum(timePrecisions),
      // Recalled to explain the news rather than reported as news.
      background: z.boolean(),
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

export interface VerifiedClaim extends Omit<RawClaim, "assertions"> {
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

// Applies the code-side guarantees: verbatim spans, known references, valid countries.
export const verifyExtraction = (
  raw: RawExtraction,
  verify: (span: string) => { start: number; end: number; text: string } | null
): VerificationReport => {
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
