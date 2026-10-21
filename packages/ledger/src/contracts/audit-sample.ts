import type { JudgedDimensions } from "../trust";
import type { TrustLabel } from "../vocabulary";
import type { JudgeResult } from "./check-judge";
import { settleJudgements } from "./settle-judge";
import type { StoryView } from "./story";

// The auditor's random sample (ARCHITECTURE.md §6): it judges a sample of a story's claims blind,
// by the editor's own rules, and code compares the labels its judgements settle to with the
// editor's. Agreement on labels, and on each judged dimension, is the score the owner watches.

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

/** Up to `size` judged claims, chosen by a seeded shuffle so a replay picks the same. */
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
  const order = judged.map((id) => ({ id, at: next() }));
  return order
    .toSorted((a, b) => a.at - b.at)
    .slice(0, size)
    .map((o) => o.id);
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
  let agreed = 0;
  for (const id of sample) {
    const theirs = editor.get(id);
    if (!theirs?.label) {
      continue;
    }
    const ours = labels.get(id) ?? null;
    if (ours === theirs.label) {
      agreed += 1;
    } else {
      disagreements.push({ claimId: id, editor: theirs.label, auditor: ours });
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
  };
};
