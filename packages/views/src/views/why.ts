import { trustLabels } from "@world-ledger/domain/vocabulary";
import type { TrustLabel } from "@world-ledger/domain/vocabulary";
import { z } from "zod";

import { standingOf } from "../standing";
import { dimensionLines, labelReason, parseDimensions } from "../why";
import { standingSchema } from "./base";

// "Why this label" (UI milestone 6): one claim's standing, the rule that gave it, the editor's
// judged dimensions and words, and the labels it had before.

export const whyViewSchema = z.object({
  claimId: z.string(),
  proposition: z.string(),
  standing: standingSchema,
  label: z.enum(trustLabels).nullable(),
  // Null until the editor first judges the claim.
  judged: z
    .object({
      at: z.number(),
      rulesVersion: z.string(),
      reason: z.string(),
      rationale: z.string(),
      dimensions: z.array(
        z.object({ key: z.string(), name: z.string(), value: z.string() })
      ),
      incentives: z.array(
        z.object({
          party: z.string(),
          gains: z.string(),
          alignment: z.string(),
        })
      ),
    })
    .nullable(),
  // Its standing before each later judgement, newest first.
  earlier: z.array(z.object({ standing: standingSchema, at: z.number() })),
});
export type WhyView = z.infer<typeof whyViewSchema>;

export interface AssessmentRow {
  label: TrustLabel;
  dimensions: unknown;
  incentives: { party: string; gains: string; alignment: string }[];
  rationale: string;
  rulesVersion: string;
  at: number;
}

/** The view from a claim and its assessments, newest first. */
export const whyView = (
  claim: { id: string; proposition: string; label: TrustLabel | null },
  assessments: AssessmentRow[]
): WhyView => {
  const [latest, ...rest] = assessments;
  const dimensions = latest ? parseDimensions(latest.dimensions) : null;
  return {
    claimId: claim.id,
    proposition: claim.proposition,
    standing: standingOf(claim.label),
    label: claim.label,
    judged:
      latest && claim.label
        ? {
            at: latest.at,
            rulesVersion: latest.rulesVersion,
            reason: labelReason(claim.label, dimensions ?? {}),
            rationale: latest.rationale,
            dimensions: dimensions ? dimensionLines(dimensions) : [],
            incentives: latest.incentives,
          }
        : null,
    earlier: rest.map((a) => ({ standing: standingOf(a.label), at: a.at })),
  };
};
