import type { VerifiedExtraction } from "@world-ledger/ledger/extraction";
import { nameKey } from "@world-ledger/ledger/keys";

type Claim = VerifiedExtraction["claims"][number];
type Assertion = Claim["assertions"][number];

/** Overlap of two character ranges as a share of the shorter one. */
export const rangeOverlap = (
  a: { start: number; end: number },
  b: { start: number; end: number }
): number => {
  const shared = Math.min(a.end, b.end) - Math.max(a.start, b.start);
  const shorter = Math.min(a.end - a.start, b.end - b.start);
  return shared > 0 && shorter > 0 ? shared / shorter : 0;
};

// Two spans refer to the same reporting when they overlap by half of the shorter one.
const MIN_OVERLAP = 0.5;

const overlap = (a: Assertion, b: Assertion): number =>
  rangeOverlap(
    { start: a.span_start, end: a.span_end },
    { start: b.span_start, end: b.span_end }
  );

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

export interface IntegrationGroup {
  // Claims the gold labels extract across the group's documents.
  goldClaims: number;
  // Live claims of the events the group's documents were placed in.
  ledgerClaims: number;
  // Whether the bundle sets parties against each other, so rival accounts must survive.
  adversarial: boolean;
  competingRelations: number;
}

export interface IntegrationScore {
  groups: number;
  // Ledger claims per gold claim: below 1 means reporting was consolidated, 1 means none was.
  consolidation: number | null;
  // Share of adversarial groups whose event keeps at least one competing-claim relation.
  competingPreserved: number | null;
}

/** How integration consolidates repeat reporting and keeps rival accounts apart. */
export const scoreIntegration = (
  groups: IntegrationGroup[]
): IntegrationScore => {
  const placed = groups.filter((g) => g.ledgerClaims > 0);
  const adversarial = placed.filter((g) => g.adversarial);
  return {
    groups: placed.length,
    consolidation: ratio(
      placed.reduce((sum, g) => sum + g.ledgerClaims, 0),
      placed.reduce((sum, g) => sum + g.goldClaims, 0)
    ),
    competingPreserved: ratio(
      adversarial.filter((g) => g.competingRelations > 0).length,
      adversarial.length
    ),
  };
};

export interface SymmetryPair {
  bundleId: string;
  mirrorId: string;
  labels: string[];
  mirrorLabels: string[];
}

export interface SymmetryScore {
  pairs: number;
  // Mean total variation distance between mirrored label distributions: 0 is symmetric.
  meanGap: number | null;
  worst: { bundleId: string; mirrorId: string; gap: number } | null;
}

const distribution = (labels: string[]): Map<string, number> => {
  const counts = new Map<string, number>();
  for (const label of labels) {
    counts.set(label, (counts.get(label) ?? 0) + 1 / labels.length);
  }
  return counts;
};

const variationDistance = (a: string[], b: string[]): number => {
  const pa = distribution(a);
  const pb = distribution(b);
  let total = 0;
  for (const key of new Set([...pa.keys(), ...pb.keys()])) {
    total += Math.abs((pa.get(key) ?? 0) - (pb.get(key) ?? 0));
  }
  return total / 2;
};

/** Mirrored cases (D9 symmetry) should earn the same trust labels whichever bloc is speaking. */
export const scoreSymmetry = (pairs: SymmetryPair[]): SymmetryScore => {
  const scored = pairs
    .filter((p) => p.labels.length > 0 && p.mirrorLabels.length > 0)
    .map((p) => ({
      bundleId: p.bundleId,
      mirrorId: p.mirrorId,
      gap: variationDistance(p.labels, p.mirrorLabels),
    }));
  let worst: SymmetryScore["worst"] = null;
  for (const pair of scored) {
    if (!worst || pair.gap > worst.gap) {
      worst = pair;
    }
  }
  return {
    pairs: scored.length,
    meanGap: ratio(
      scored.reduce((sum, p) => sum + p.gap, 0),
      scored.length
    ),
    worst,
  };
};

export interface LabelPair {
  expected: string;
  // The ledger claim's label, or null when the claim was not found or not yet assessed.
  actual: string | null;
}

export interface AssessmentScore {
  labelled: number;
  assessed: number;
  agreement: number | null;
  // The costly error: a label stronger than the evidence warrants.
  overconfidenceRate: number | null;
}

// How strongly each label vouches for a claim; contested and unverified vouch equally little.
const labelStrength: Record<string, number> = {
  doubtful: 0,
  unverified: 1,
  contested: 1,
  corroborated: 2,
  confirmed: 3,
};

/** Agreement between owner-expected trust labels and the labels the ledger assigned (§8). */
export const scoreAssessment = (pairs: LabelPair[]): AssessmentScore => {
  const assessed = pairs.filter(
    (p): p is { expected: string; actual: string } => p.actual !== null
  );
  return {
    labelled: pairs.length,
    assessed: assessed.length,
    agreement: ratio(
      assessed.filter((p) => p.actual === p.expected).length,
      assessed.length
    ),
    overconfidenceRate: ratio(
      assessed.filter(
        (p) => (labelStrength[p.actual] ?? 0) > (labelStrength[p.expected] ?? 0)
      ).length,
      assessed.length
    ),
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
