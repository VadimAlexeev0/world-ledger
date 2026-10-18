import type { Modality, Stance, TrustLabel } from "./api-types";
import { isRecord } from "./format";

// The API returns extraction output and gold labels as untyped JSON; these mirror the
// pipeline's VerifiedExtraction (packages/ledger/src/extraction.ts) for display and editing.

export interface LabelMention {
  key: string;
  surface: string;
  name: string;
  type: string;
  description: string;
  qid?: string | null;
}

export interface LabelOccurrence {
  key: string;
  type: string;
  summary: string;
  place: string | null;
  country: string | null;
  time_start: string;
  time_end: string | null;
  time_precision: string;
  // Absent on extractions before extract-4, which recorded news only.
  background?: boolean;
  participants: { mention: string; role: string }[];
}

export interface LabelAssertion {
  actor_mention: string | null;
  actor_label: string;
  relay_chain: string[];
  stance: Stance;
  span: string;
  span_english: string | null;
  span_start?: number;
  span_end?: number;
}

export interface LabelClaim {
  key: string;
  occurrence: string;
  proposition: string;
  modality: Modality;
  high_impact: string | null;
  durable: boolean;
  assertions: LabelAssertion[];
  // Gold only: the trust label the owner expects the ledger to reach.
  trust_label?: TrustLabel | null;
}

export interface Extraction {
  mentions: LabelMention[];
  occurrences: LabelOccurrence[];
  claims: LabelClaim[];
}

export const asExtraction = (value: unknown): Extraction | null => {
  if (!isRecord(value)) {
    return null;
  }
  const { mentions, occurrences, claims } = value;
  if (
    !(
      Array.isArray(mentions) &&
      Array.isArray(occurrences) &&
      Array.isArray(claims)
    )
  ) {
    return null;
  }
  return value as unknown as Extraction;
};

/** Character ranges of every assertion span, located by offsets or by search. */
export const spanRanges = (
  body: string,
  extraction: Extraction | null
): [number, number][] => {
  if (!extraction) {
    return [];
  }
  const ranges: [number, number][] = [];
  for (const claim of extraction.claims) {
    for (const assertion of claim.assertions) {
      const hasOffsets =
        typeof assertion.span_start === "number" &&
        typeof assertion.span_end === "number" &&
        body.slice(assertion.span_start, assertion.span_end) === assertion.span;
      if (
        hasOffsets &&
        assertion.span_start !== undefined &&
        assertion.span_end !== undefined
      ) {
        ranges.push([assertion.span_start, assertion.span_end]);
      } else {
        const start = body.indexOf(assertion.span);
        if (start !== -1) {
          ranges.push([start, start + assertion.span.length]);
        }
      }
    }
  }
  return ranges.toSorted((a, b) => a[0] - b[0]);
};
