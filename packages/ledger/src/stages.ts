// Structured outputs of the smaller pipeline stages.
import {
  claimRelationKinds,
  eventLinkTypes,
  impacts,
  levels,
  thesisRelations,
} from "@world-ledger/db/schema/ledger";
import { z } from "zod";

import { families } from "./taxonomy";
import { judgedDimensionsSchema, incentiveValues } from "./trust";

const [firstFamily, ...otherFamilies] = families;
if (!firstFamily) {
  throw new Error("Taxonomy is empty");
}

export const triageSchema = z.object({
  newsworthy: z.boolean(),
  reason: z.string(),
  family: z.enum([firstFamily, ...otherFamilies]),
  impact: z.enum(impacts),
});

export type Triage = z.infer<typeof triageSchema>;

export const resolutionSchema = z.object({
  decisions: z.array(
    z.object({
      mention: z.string(),
      // A candidate ID from the list, or "new".
      choice: z.string(),
      confidence: z.enum(levels),
    })
  ),
});

export type Resolution = z.infer<typeof resolutionSchema>;

export const nameOwners = ["a", "b", "both", "neither"] as const;

export const dedupeSchema = z.object({
  decisions: z.array(
    z.object({
      pair: z.string(),
      reason: z.string(),
      same: z.boolean(),
      confidence: z.enum(levels),
      // For two different things: whom each shared name belongs to.
      names: z.array(
        z.object({ name: z.string(), belongs_to: z.enum(nameOwners) })
      ),
    })
  ),
});

export type DedupeDecision = z.infer<typeof dedupeSchema>["decisions"][number];

export const gateSchema = z.object({
  action: z.enum(["attach", "create"]),
  event_id: z.string().nullable(),
  reason: z.string(),
});

export type GateDecision = z.infer<typeof gateSchema>;

export const assessmentSchema = z.object({
  incentives: z.array(
    z.object({
      party: z.string(),
      interest: z.string(),
      alignment: z.enum(incentiveValues),
    })
  ),
  dimensions: judgedDimensionsSchema,
  rationale: z.string(),
});

export type AssessmentOutput = z.infer<typeof assessmentSchema>;

// One call judges several claims of one event; each item names its claim by the prompt's key,
// first and constrained to the batch's keys, so decoding cannot drift to another label.
export const assessmentBatchSchema = (keys: [string, ...string[]]) =>
  z.object({
    assessments: z.array(
      z.object({ key: z.enum(keys) }).extend(assessmentSchema.shape)
    ),
  });

export const thesisMatchSchema = z.object({
  action: z.enum(["link", "create", "none"]),
  thesis_id: z.string().nullable(),
  proposition: z.string().nullable(),
  relation: z.enum(thesisRelations),
  rationale: z.string(),
});

export type ThesisMatch = z.infer<typeof thesisMatchSchema>;

export const thesisAssessmentSchema = z.object({
  incentives: z.array(
    z.object({
      party: z.string(),
      interest: z.string(),
      alignment: z.enum(incentiveValues),
    })
  ),
  rationale: z.string(),
});

export type ThesisAssessmentOutput = z.infer<typeof thesisAssessmentSchema>;

const claimRelationSchema = z
  .object({ kind: z.enum(claimRelationKinds), claim_id: z.string() })
  .nullable();

// One document's placement: keys first and constrained to the document's own, so decoding
// cannot drift onto another occurrence or claim.
export const placementSchema = (
  occurrenceKeys: [string, ...string[]],
  claimKeys: [string, ...string[]]
) =>
  z.object({
    occurrences: z.array(
      z.object({
        key: z.enum(occurrenceKeys),
        action: z.enum(["attach", "create"]),
        event_id: z.string().nullable(),
        confidence: z.enum(levels),
        alternative_event_id: z.string().nullable(),
        reason: z.string(),
        impact: z.enum(impacts),
        claims: z.array(
          z.object({
            key: z.enum(claimKeys),
            same_as: z.string().nullable(),
            relation: claimRelationSchema,
          })
        ),
        // Judged after linking: whether what is new changes what a reader of the event knows.
        material: z.boolean(),
        headline: z.string().nullable(),
      })
    ),
  });

export type Placement = z.infer<ReturnType<typeof placementSchema>>;

// Relinking of claims placed in parallel: refs are the new claims' own.
export const linkSchema = (claimRefs: [string, ...string[]]) =>
  z.object({
    claims: z.array(
      z.object({
        ref: z.enum(claimRefs),
        same_as: z.string().nullable(),
        relation: claimRelationSchema,
      })
    ),
  });

export type Link = z.infer<ReturnType<typeof linkSchema>>;

export const narrationSchema = z.object({
  title: z.string(),
  summary: z.string(),
  understanding: z.object({
    statements: z.array(
      z.object({ text: z.string(), claims: z.array(z.string()) })
    ),
    open_questions: z.array(z.string()),
    analysis: z.string().nullable(),
  }),
  links: z.array(
    z.object({
      event_id: z.string(),
      type: z.enum(eventLinkTypes),
      rationale: z.string(),
      confidence: z.enum(levels),
    })
  ),
  topics: z.array(z.string()),
  duplicate_of: z.array(z.object({ event_id: z.string(), reason: z.string() })),
});

export type Narration = z.infer<typeof narrationSchema>;
