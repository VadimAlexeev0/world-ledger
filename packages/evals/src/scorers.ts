import type { VerifiedExtraction } from "@world-ledger/ledger/extraction";
import { nameKey } from "@world-ledger/ledger/keys";

type Claim = VerifiedExtraction["claims"][number];
type Assertion = Claim["assertions"][number];

// Two spans refer to the same reporting when they overlap by half of the shorter one.
const MIN_OVERLAP = 0.5;

const overlap = (a: Assertion, b: Assertion): number => {
  const shared =
    Math.min(a.span_end, b.span_end) - Math.max(a.span_start, b.span_start);
  const shorter = Math.min(
    a.span_end - a.span_start,
    b.span_end - b.span_start
  );
  return shared > 0 && shorter > 0 ? shared / shorter : 0;
};

const claimOverlap = (a: Claim, b: Claim): number =>
  Math.max(
    0,
    ...a.assertions.flatMap((x) => b.assertions.map((y) => overlap(x, y)))
  );

const sameActor = (a: Assertion, b: Assertion): boolean => {
  const x = nameKey(a.actor_label);
  const y = nameKey(b.actor_label);
  return x === y || x.includes(y) || y.includes(x);
};

const ratio = (part: number, whole: number): number | null =>
  whole === 0 ? null : part / whole;

export interface ExtractionScore {
  goldClaims: number;
  predictedClaims: number;
  matchedClaims: number;
  claimRecall: number | null;
  claimPrecision: number | null;
  spanValidity: number | null;
  attributionPrecision: number | null;
  stanceAgreement: number | null;
}

/** Matches predicted to gold claims one-to-one by span overlap, then scores attribution. */
export const scoreExtraction = (
  gold: VerifiedExtraction,
  predicted: VerifiedExtraction,
  spans: { total: number; dropped: number }
): ExtractionScore => {
  const pairs = gold.claims
    .flatMap((g, gi) =>
      predicted.claims.map((p, pi) => ({ gi, pi, score: claimOverlap(g, p) }))
    )
    .filter((pair) => pair.score >= MIN_OVERLAP)
    .toSorted((a, b) => b.score - a.score);
  const usedGold = new Set<number>();
  const usedPredicted = new Set<number>();
  const matches: { g: Claim; p: Claim }[] = [];
  for (const pair of pairs) {
    const g = gold.claims[pair.gi];
    const p = predicted.claims[pair.pi];
    if (g && p && !usedGold.has(pair.gi) && !usedPredicted.has(pair.pi)) {
      usedGold.add(pair.gi);
      usedPredicted.add(pair.pi);
      matches.push({ g, p });
    }
  }
  let assertionPairs = 0;
  let sameActors = 0;
  let sameStances = 0;
  for (const { g, p } of matches) {
    for (const a of p.assertions) {
      const best = g.assertions.find((b) => overlap(a, b) >= MIN_OVERLAP);
      if (best) {
        assertionPairs += 1;
        sameActors += sameActor(a, best) ? 1 : 0;
        sameStances += a.stance === best.stance ? 1 : 0;
      }
    }
  }
  return {
    goldClaims: gold.claims.length,
    predictedClaims: predicted.claims.length,
    matchedClaims: matches.length,
    claimRecall: ratio(matches.length, gold.claims.length),
    claimPrecision: ratio(matches.length, predicted.claims.length),
    spanValidity: ratio(spans.total - spans.dropped, spans.total),
    attributionPrecision: ratio(sameActors, assertionPairs),
    stanceAgreement: ratio(sameStances, assertionPairs),
  };
};

export interface GoldPlacement {
  bundleId: string;
  documentId: string;
  eventGroup: string;
}

export interface MatchingScore {
  pairs: number;
  pairPrecision: number | null;
  pairRecall: number | null;
  duplicateRate: number | null;
}

/** Pairwise agreement between gold event groups and the ledger's event assignments. */
export const scoreMatching = (
  gold: GoldPlacement[],
  eventsByDocument: Map<string, Set<string>>
): MatchingScore => {
  let truePositive = 0;
  let falsePositive = 0;
  let falseNegative = 0;
  let pairs = 0;
  for (let i = 0; i < gold.length; i += 1) {
    for (let j = i + 1; j < gold.length; j += 1) {
      const a = gold[i];
      const b = gold[j];
      if (a && b && a.bundleId === b.bundleId) {
        pairs += 1;
        const sameGroup = a.eventGroup === b.eventGroup;
        const eventsA = eventsByDocument.get(a.documentId) ?? new Set();
        const shared = [...(eventsByDocument.get(b.documentId) ?? [])].some(
          (e) => eventsA.has(e)
        );
        if (sameGroup && shared) {
          truePositive += 1;
        } else if (sameGroup) {
          falseNegative += 1;
        } else if (shared) {
          falsePositive += 1;
        }
      }
    }
  }
  const groups = new Map<string, Set<string>>();
  for (const placement of gold) {
    const key = `${placement.bundleId}/${placement.eventGroup}`;
    const events = groups.get(key) ?? new Set<string>();
    for (const e of eventsByDocument.get(placement.documentId) ?? []) {
      events.add(e);
    }
    groups.set(key, events);
  }
  const placedGroups = [...groups.values()].filter((events) => events.size > 0);
  return {
    pairs,
    pairPrecision: ratio(truePositive, truePositive + falsePositive),
    pairRecall: ratio(truePositive, truePositive + falseNegative),
    duplicateRate: ratio(
      placedGroups.filter((events) => events.size > 1).length,
      placedGroups.length
    ),
  };
};

export interface ResolutionScore {
  labelled: number;
  correct: number;
  qidAccuracy: number | null;
}

export const scoreResolution = (
  gold: { key: string; qid: string }[],
  predictedQids: Map<string, string | null>
): ResolutionScore => {
  const correct = gold.filter((g) => predictedQids.get(g.key) === g.qid).length;
  return {
    labelled: gold.length,
    correct,
    qidAccuracy: ratio(correct, gold.length),
  };
};

export const meanOf = <T extends object>(
  rows: T[],
  key: keyof T
): number | null => {
  const values = rows
    .map((row) => row[key])
    .filter((v): v is T[keyof T] & number => typeof v === "number");
  return values.length === 0
    ? null
    : values.reduce((a, b) => a + b, 0) / values.length;
};
