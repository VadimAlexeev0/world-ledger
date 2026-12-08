import { isBacking } from "../evidence";
import type { JudgedDimensions } from "../trust";
import { trustLabels } from "../vocabulary";
import type { TrustLabel } from "../vocabulary";
import type { JudgeResult } from "./check-judge";
import { settleJudgements } from "./settle-judge";
import type { StoryView } from "./story";

// The auditor's random sample (architecture.md §6): it judges a sample of a story's claims blind,
// by the editor's own rules, and code compares the labels its judgements settle to with the
// editor's. Agreement on labels, and on each judged dimension, is the score the owner watches.
//
// Symmetry (product.md §4, guardrail 3): the sample's claims are grouped by the bloc of the outlets
// that back them, and for each bloc code counts how far the editor's labels sit from the blind
// auditor's.
// Samples add up; when the editor is harsher on one bloc's claims than on another's, against the
// same blind judge, the spread between the blocs shows it. 0 is symmetric.

/** The story with every judgement, label and the edition taken out. */
export const blindView = (view: StoryView): StoryView => ({
  ...view,
  claims: view.claims.map((c) => ({
    ...c,
    label: null,
    judged: null,
    judgedKey: null,
  })),
  relations: view.relations.map((r) => ({
    ...r,
    label: null,
    claims: r.claims.map((c) => ({ ...c, label: null })),
  })),
  outside: view.outside.map((c) => ({ ...c, label: null })),
  edition: null,
  editedAt: null,
});

/**
 * Whether the editor's judgement decides a claim's label: more than one outlet backs it, or a
 * claim rivals it. One outlet alone caps a claim at unverified by rule, whatever is judged.
 */
const judgementDecides = (view: StoryView, claimId: string): boolean => {
  const claim = view.claims.find((c) => c.id === claimId);
  const outlets = new Set(
    view.assertions
      .filter((a) => a.claimId === claimId && isBacking(a))
      .map((a) => a.sourceId)
  );
  return outlets.size > 1 || (claim?.rivals.length ?? 0) > 0;
};

/**
 * Up to `size` judged claims, chosen by a seeded shuffle so a replay picks the same; claims whose
 * label the editor's judgement decides come first.
 */
export const sampleClaims = (
  view: StoryView,
  size: number,
  seed: number
): string[] => {
  let state = seed % 2_147_483_647 || 1;
  const next = () => {
    state = (state * 16_807) % 2_147_483_647;
    return state / 2_147_483_647;
  };
  const judged = view.claims
    .filter((c) => c.label && c.judged)
    .map((c) => c.id);
  const order = judged.map((id) => ({
    id,
    first: judgementDecides(view, id) ? 0 : 1,
    at: next(),
  }));
  return order
    .toSorted((a, b) => a.first - b.first || a.at - b.at)
    .slice(0, size)
    .map((o) => o.id);
};

// How far an editor's label sits from the auditor's, in steps along the labels from the
// strongest to the weakest: above 0, the editor labelled the claim weaker than the auditor did.
const weakness = (label: TrustLabel) => trustLabels.indexOf(label);

/** One bloc's claims across samples. */
export interface BlocTally {
  claims: number;
  agreed: number;
  // Claims the auditor labelled too, and the sum of the editor's steps from its label.
  compared: number;
  gap: number;
}

export type SymmetryTally = Record<string, BlocTally>;

// Claims backed by outlets of more than one bloc, or by none, are counted under these and left
// out of the spread.
export const SEVERAL_BLOCS = "several";
const NO_BLOC = "none";

/** The bloc of the outlets that back a claim, when they share one. */
const blocOfClaim = (view: StoryView, claimId: string): string => {
  const blocOf = new Map(view.sources.map((s) => [s.id, s.bloc]));
  const blocs = new Set(
    view.assertions
      .filter((a) => a.claimId === claimId && isBacking(a))
      .map((a) => blocOf.get(a.sourceId))
      .filter((b): b is string => Boolean(b))
  );
  if (blocs.size === 0) {
    return NO_BLOC;
  }
  return blocs.size === 1 ? ([...blocs][0] ?? NO_BLOC) : SEVERAL_BLOCS;
};

export interface SampleScore {
  claims: number;
  // Claims where the auditor's judgements settle to the editor's label.
  agreed: number;
  rate: number;
  // Agreement on each judged dimension, across the sample.
  byDimension: Record<string, number>;
  disagreements: {
    claimId: string;
    editor: TrustLabel;
    auditor: TrustLabel | null;
  }[];
  // The sample's claims by the bloc of the outlets that back them.
  byBloc: SymmetryTally;
}

const DIMENSIONS: (keyof JudgedDimensions)[] = [
  "self_attested",
  "independent_corroboration",
  "evidence_proximity",
  "incentive_alignment",
  "contestation",
  "specificity",
  "plausibility",
  "contradicted_against_interest",
];

export const scoreSample = (
  view: StoryView,
  sample: readonly string[],
  judge: JudgeResult
): SampleScore => {
  const { labels } = settleJudgements(blindView(view), judge);
  const editor = new Map(view.claims.map((c) => [c.id, c]));
  const auditor = new Map(judge.judgements.map((j) => [j.claimId, j]));
  const disagreements: SampleScore["disagreements"] = [];
  const same = Object.fromEntries(DIMENSIONS.map((d) => [d, 0]));
  const byBloc: SymmetryTally = {};
  let agreed = 0;
  for (const id of sample) {
    const theirs = editor.get(id);
    if (!theirs?.label) {
      continue;
    }
    const ours = labels.get(id) ?? null;
    const bloc = blocOfClaim(view, id);
    const tally = byBloc[bloc] ?? { claims: 0, agreed: 0, compared: 0, gap: 0 };
    byBloc[bloc] = tally;
    tally.claims += 1;
    if (ours === theirs.label) {
      agreed += 1;
      tally.agreed += 1;
    } else {
      disagreements.push({ claimId: id, editor: theirs.label, auditor: ours });
    }
    if (ours) {
      tally.compared += 1;
      tally.gap += weakness(theirs.label) - weakness(ours);
    }
    const judged = auditor.get(id)?.dimensions;
    for (const d of DIMENSIONS) {
      if (judged && theirs.judged && judged[d] === theirs.judged[d]) {
        same[d] = (same[d] ?? 0) + 1;
      }
    }
  }
  const claims = sample.length;
  return {
    claims,
    agreed,
    rate: claims > 0 ? agreed / claims : 0,
    byDimension: Object.fromEntries(
      DIMENSIONS.map((d) => [d, claims > 0 ? (same[d] ?? 0) / claims : 0])
    ),
    disagreements,
    byBloc,
  };
};

/** Two tallies added, bloc by bloc. */
export const addTallies = (
  a: SymmetryTally,
  b: SymmetryTally
): SymmetryTally => {
  const sum: SymmetryTally = { ...a };
  for (const [bloc, t] of Object.entries(b)) {
    const before = sum[bloc] ?? { claims: 0, agreed: 0, compared: 0, gap: 0 };
    sum[bloc] = {
      claims: before.claims + t.claims,
      agreed: before.agreed + t.agreed,
      compared: before.compared + t.compared,
      gap: before.gap + t.gap,
    };
  }
  return sum;
};

// A bloc's lean counts toward the spread once this many of its claims have been sampled.
export const SYMMETRY_MIN_CLAIMS = 8;

export interface Symmetry {
  // The widest difference in lean between two measured blocs, in label steps; null until two
  // blocs have enough claims.
  spread: number | null;
  blocs: {
    bloc: string;
    claims: number;
    rate: number;
    // The editor's mean steps from the auditor: above 0, harsher on this bloc's claims.
    lean: number;
    measured: boolean;
  }[];
}

export const symmetryOf = (tally: SymmetryTally): Symmetry => {
  const blocs = Object.entries(tally)
    .filter(([bloc]) => bloc !== SEVERAL_BLOCS && bloc !== NO_BLOC)
    .map(([bloc, t]) => ({
      bloc,
      claims: t.claims,
      rate: t.claims > 0 ? t.agreed / t.claims : 0,
      lean: t.compared > 0 ? t.gap / t.compared : 0,
      measured: t.claims >= SYMMETRY_MIN_CLAIMS,
    }))
    .toSorted((x, y) => y.claims - x.claims);
  const leans = blocs.filter((b) => b.measured).map((b) => b.lean);
  return {
    spread: leans.length >= 2 ? Math.max(...leans) - Math.min(...leans) : null,
    blocs,
  };
};
