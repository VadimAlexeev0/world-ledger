import { evidenceKey, labelOf } from "../evidence";
import type { EvidenceAssertion } from "../evidence";
import { deriveRelationLabel } from "../trust";
import type { Dimensions } from "../trust";
import type { ClaimRelationKind, TrustLabel } from "../vocabulary";
import type { JudgeResult, ResolvedJudgement } from "./check-judge";
import type { StoryView } from "./story";

// What the judge phase settles, by rule (rules-5): each judged claim's label from its dimensions,
// with corroboration held to what its backing allows; the evidence key the judgement saw; and the
// labels of relations, which follow from their claims. Pure, from the view the session was shown,
// so the writer is told the same standings the ledger will store.

export interface Assessment {
  claimId: string;
  dimensions: Dimensions;
  incentives: ResolvedJudgement["incentives"];
  rationale: string;
  label: TrustLabel;
  evidenceKey: string;
}

export interface Settled {
  // Every live claim of the story, by ID, as it will stand: judged now, or as it was.
  labels: Map<string, TrustLabel>;
  assessments: Assessment[];
  // Relations whose label changes.
  relations: { relationId: string; label: TrustLabel }[];
}

interface Rival {
  claimId: string;
  kind: ClaimRelationKind;
}

/** Each claim's assertions as the trust rules read them. */
export const evidenceByClaim = (
  view: StoryView
): Map<string, EvidenceAssertion[]> => {
  const sources = new Map(view.sources.map((s) => [s.id, s]));
  const out = new Map<string, EvidenceAssertion[]>();
  for (const a of view.assertions) {
    const source = sources.get(a.sourceId);
    const list = out.get(a.claimId) ?? [];
    list.push({
      stance: a.stance,
      actorEntityId: a.actorEntityId,
      actorLabel: a.actorLabel,
      via: a.via,
      source: {
        name: source?.name ?? a.sourceId,
        bloc: source?.bloc ?? "unknown",
        originGroup: source?.originGroup ?? a.sourceId,
      },
    });
    out.set(a.claimId, list);
  }
  return out;
};

/** Claims whose evidence changed since their last judgement, or that were never judged. */
export const dueClaims = (view: StoryView): Set<string> => {
  const evidence = evidenceByClaim(view);
  return new Set(
    view.claims
      .filter(
        (c) =>
          c.judgedKey !== evidenceKey(c, evidence.get(c.id) ?? [], c.rivals)
      )
      .map((c) => c.id)
  );
};

/** The evidence each claim will have once the judge's relinks apply. */
const evidenceAfter = (view: StoryView, judge: JudgeResult) => {
  const assertions = evidenceByClaim(view);
  const rivals = new Map<string, Rival[]>(
    view.claims.map((c) => [c.id, [...c.rivals]])
  );
  for (const r of judge.relinks) {
    if (r.kind === "same_as") {
      assertions.set(r.otherId, [
        ...(assertions.get(r.otherId) ?? []),
        ...(assertions.get(r.claimId) ?? []),
      ]);
      continue;
    }
    rivals.get(r.claimId)?.push({ claimId: r.otherId, kind: r.kind });
    rivals.get(r.otherId)?.push({ claimId: r.claimId, kind: r.kind });
  }
  return { assertions, rivals };
};

const UNJUDGED: TrustLabel = "unverified";

/**
 * Claims not judged this time whose judgement stands, read again under the current rules: when the
 * rules change only how code reads a judgement (rules-7), a story's next edit brings its labels up to
 * date at no model cost. Only a label that changes is written, with the judgement's own reasons.
 */
const derivedAgain = (
  view: StoryView,
  judge: JudgeResult,
  labels: Map<string, TrustLabel>,
  after: ReturnType<typeof evidenceAfter>
): Assessment[] => {
  const judgedNow = new Set(judge.judgements.map((j) => j.claimId));
  const evidence = evidenceByClaim(view);
  return view.claims.flatMap((c): Assessment[] => {
    const why = c.judgedWhy;
    if (!(c.judged && why && labels.has(c.id)) || judgedNow.has(c.id)) {
      return [];
    }
    const key = evidenceKey(c, evidence.get(c.id) ?? [], c.rivals);
    if (c.judgedKey !== key) {
      return [];
    }
    const { label, dimensions } = labelOf(
      c.judged,
      after.assertions.get(c.id) ?? [],
      { modality: c.modality, rivals: after.rivals.get(c.id) ?? [] }
    );
    if (label === (c.label ?? UNJUDGED)) {
      return [];
    }
    labels.set(c.id, label);
    return [
      {
        claimId: c.id,
        dimensions,
        incentives: why.incentives,
        rationale: why.rationale,
        label,
        evidenceKey: key,
      },
    ];
  });
};

/** Labels, assessments and relation labels once the judge phase's result applies. */
export const settleJudgements = (
  view: StoryView,
  judge: JudgeResult
): Settled => {
  const { assertions, rivals } = evidenceAfter(view, judge);
  const claims = new Map(view.claims.map((c) => [c.id, c]));
  const away = new Set(
    judge.relinks.filter((r) => r.kind === "same_as").map((r) => r.claimId)
  );
  const labels = new Map<string, TrustLabel>();
  for (const c of view.claims) {
    if (!away.has(c.id)) {
      labels.set(c.id, c.label ?? UNJUDGED);
    }
  }
  const assessments = judge.judgements.flatMap((j): Assessment[] => {
    const claim = claims.get(j.claimId);
    if (!claim || away.has(j.claimId)) {
      return [];
    }
    const backing = assertions.get(j.claimId) ?? [];
    const { label, dimensions } = labelOf(j.dimensions, backing, {
      modality: claim.modality,
      rivals: rivals.get(j.claimId) ?? [],
    });
    labels.set(j.claimId, label);
    return [
      {
        claimId: j.claimId,
        dimensions,
        incentives: j.incentives,
        rationale: j.rationale,
        label,
        evidenceKey: evidenceKey(claim, backing, rivals.get(j.claimId) ?? []),
      },
    ];
  });
  assessments.push(
    ...derivedAgain(view, judge, labels, { assertions, rivals })
  );
  const relations = view.relations.flatMap((r) => {
    const label = deriveRelationLabel(
      r.claims.map((c) => ({
        stance: c.stance,
        label: labels.get(c.claimId) ?? c.label,
      }))
    );
    return label === r.label ? [] : [{ relationId: r.id, label }];
  });
  return { labels, assessments, relations };
};
