import type {
  contestationValues,
  corroborationValues,
  gradeValues,
  incentiveValues,
  proximityValues,
} from "@world-ledger/domain/trust";
import {
  judgedDimensionsSchema,
  provenanceValues,
} from "@world-ledger/domain/trust";
import type { TrustLabel } from "@world-ledger/domain/vocabulary";
import { z } from "zod";

// "Why this label" (UI milestone 6): the editor's judged dimensions in plain words, and the rule
// (packages/domain/src/trust.ts, rules-6) that turns them into the label. The rule sentences follow
// deriveTrustLabel's order; a change to the rules changes them here too.

const dimensionsSchema = judgedDimensionsSchema.partial().extend({
  provenance_health: z.enum(provenanceValues).optional(),
});
export type StoredDimensions = z.infer<typeof dimensionsSchema>;

/** The dimensions as an assessment stored them; null when they do not parse. */
export const parseDimensions = (raw: unknown): StoredDimensions | null => {
  const parsed = dimensionsSchema.safeParse(raw);
  return parsed.success ? parsed.data : null;
};

export { TRUST_RULES_VERSION } from "@world-ledger/domain/trust";

type Of<T extends readonly string[]> = Record<T[number], string>;

const CORROBORATION: Of<typeof corroborationValues> = {
  none: "None yet",
  single_bloc: "From sources within one bloc",
  cross_bloc: "From sources in more than one bloc",
};

const PROXIMITY: Of<typeof proximityValues> = {
  primary: "Primary: the record, document or act itself",
  direct_witness: "A direct witness",
  official: "An official account",
  secondary: "Second-hand",
  unknown: "Not known",
};

const INCENTIVE: Of<typeof incentiveValues> = {
  against_interest: "Says it against its own interest",
  neutral: "Neither gains nor loses by it",
  self_serving: "Gains by it",
};

const CONTESTATION: Of<typeof contestationValues> = {
  none: "None",
  minor: "Minor",
  material: "Material",
  high: "High",
};

const GRADE: Of<typeof gradeValues> = {
  low: "Low",
  medium: "Medium",
  high: "High",
};

const PROVENANCE: Of<typeof provenanceValues> = {
  complete: "Traced from the speaker to the outlet",
  partial: "Partly traced",
  broken: "Broken",
};

const kindOfClaim = (d: StoredDimensions): string => {
  // Rules-6: a count of the enemy's losses is never the speaker's own act (product.md §5.2).
  if (d.enemy_losses) {
    return "A side’s count of its enemy’s losses in a war it is fighting";
  }
  return d.self_attested
    ? "That the speaker itself said or did something"
    : "About the world";
};

export interface DimensionLine {
  key: string;
  name: string;
  value: string;
}

/** Each judged dimension as a row: what it is, and what the editor found. */
export const dimensionLines = (d: StoredDimensions): DimensionLine[] => {
  const lines: (DimensionLine | null)[] = [
    d.self_attested === undefined
      ? null
      : {
          key: "self_attested",
          name: "Kind of claim",
          value: kindOfClaim(d),
        },
    d.independent_corroboration
      ? {
          key: "independent_corroboration",
          name: "Independent support",
          value: CORROBORATION[d.independent_corroboration],
        }
      : null,
    d.evidence_proximity
      ? {
          key: "evidence_proximity",
          name: "Evidence",
          value: d.self_attested
            ? "Primary: its own statement or act"
            : PROXIMITY[d.evidence_proximity],
        }
      : null,
    d.incentive_alignment
      ? {
          key: "incentive_alignment",
          name: "The speaker’s interest",
          // The rules set it aside for a party's own statement or act (rules-5).
          value: d.self_attested
            ? `${INCENTIVE[d.incentive_alignment]}; set aside, since the claim is its own statement or act`
            : INCENTIVE[d.incentive_alignment],
        }
      : null,
    d.contestation
      ? {
          key: "contestation",
          name: "Dispute",
          value: CONTESTATION[d.contestation],
        }
      : null,
    d.specificity
      ? { key: "specificity", name: "Specificity", value: GRADE[d.specificity] }
      : null,
    d.plausibility
      ? {
          key: "plausibility",
          name: "Plausibility",
          value: GRADE[d.plausibility],
        }
      : null,
    d.contradicted_against_interest
      ? {
          key: "contradicted_against_interest",
          name: "Contradicted",
          value: "By a party with reason to agree",
        }
      : null,
    d.provenance_health
      ? {
          key: "provenance_health",
          name: "Chain of sources",
          value: PROVENANCE[d.provenance_health],
        }
      : null,
  ];
  return lines.filter((l) => l !== null);
};

const isStrong = (d: StoredDimensions) =>
  d.evidence_proximity === "primary" ||
  d.evidence_proximity === "direct_witness";

/** What a corroborated claim lacks for confirmation, in the rule's order. */
const shortOfConfirmed = (d: StoredDimensions): string[] =>
  [
    d.independent_corroboration === "cross_bloc"
      ? null
      : "support from more than one bloc",
    isStrong(d) ? null : "primary or witness evidence",
    d.specificity === "high" ? null : "high specificity",
    d.plausibility === "low" ? "plausibility" : null,
  ].filter((s) => s !== null);

const corroboratedReason = (d: StoredDimensions): string => {
  if (d.self_attested) {
    return "Independent reporters carry what the speaker said or did. A party’s own statement or act is never more than corroborated: the record of it is not independent confirmation.";
  }
  if (d.independent_corroboration === "none") {
    return "The speaker admits it against its own interest and is placed to know, which counts on its own.";
  }
  const missing = shortOfConfirmed(d);
  return missing.length > 0
    ? `Independent sources support it. Confirmation would also need ${missing.join(", ")}.`
    : "Independent sources support it, short of what confirmation needs.";
};

/** The rule that gave the label, in the words a reader needs. */
export const labelReason = (label: TrustLabel, d: StoredDimensions): string => {
  switch (label) {
    case "confirmed": {
      return "A claim about the world that independent sources in more than one bloc support, on primary or witness evidence, specific, plausible and not materially disputed.";
    }
    case "corroborated": {
      return corroboratedReason(d);
    }
    case "one_bloc": {
      return "Independent sources support it, but all of them are in one bloc. Support from one camp only is shown as such.";
    }
    case "contested": {
      // A claim of what a party said or did is disputed only by an account that it was not
      // (rules-7): disagreement with what was said is shown beside it, not as a dispute.
      return d.self_attested
        ? "An account placed to know says it was not said or done."
        : `The dispute over it is ${d.contestation === "high" ? "high" : "material"}: credible accounts conflict.`;
    }
    case "doubtful": {
      if (d.contradicted_against_interest) {
        return "A party with reason to agree contradicts it.";
      }
      return d.enemy_losses && d.independent_corroboration === "none"
        ? "It is one side’s count of its enemy’s losses, which nobody else supports yet. Such counts gain from being high, and nobody can check them while the fighting goes on."
        : "Its speaker gains by it, it is implausible, and no sources across blocs support it.";
    }
    default: {
      if (d.provenance_health === "broken") {
        return "The chain from the speaker to the outlet is broken, so nothing can be said for it yet.";
      }
      return d.self_attested
        ? "One reporter carries it so far. A second, or the speaker’s own channel, would establish that it was said or done."
        : "No independent source supports it yet.";
    }
  }
};
