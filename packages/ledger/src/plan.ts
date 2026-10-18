import {
  claimModalities,
  claimRelationKinds,
  eventLinkTypes,
  highImpactKinds,
  impacts,
  levels,
} from "@world-ledger/db/schema/ledger";
import { z } from "zod";

export const PLAN_VERSION = "plan-2";

const NEW_PREFIX = "new:";

export const writePlanSchema = z.object({
  // Title, summary and understanding are null when the update changes nothing a reader sees:
  // repeat coverage then costs no rewrite, and the event keeps its current text.
  event: z.object({
    title: z.string().nullable(),
    summary: z.string().nullable(),
    impact: z.enum(impacts),
    boundary_confidence: z.enum(levels),
  }),
  claims: z.array(
    z.object({
      // An existing claim ID, or "new:<short-name>" for a claim this plan creates.
      ref: z.string(),
      proposition: z.string().nullable(),
      modality: z.enum(claimModalities).nullable(),
      high_impact: z.enum(highImpactKinds).nullable(),
      durable: z.boolean(),
      // Incoming extracted claims ("<document>/<claim key>") carried by this claim.
      extracted: z.array(z.string()),
    })
  ),
  relations: z.array(
    z.object({
      claim: z.string(),
      other: z.string(),
      kind: z.enum(claimRelationKinds),
      rationale: z.string(),
    })
  ),
  understanding: z
    .object({
      statements: z.array(
        z.object({ text: z.string(), claims: z.array(z.string()) })
      ),
      open_questions: z.array(z.string()),
      analysis: z.string().nullable(),
    })
    .nullable(),
  update: z.object({
    material: z.boolean(),
    kind: z.enum(["claims", "context"]),
    headline: z.string(),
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

export type WritePlan = z.infer<typeof writePlanSchema>;

export interface PlanContext {
  existingClaimIds: ReadonlySet<string>;
  incomingClaimRefs: ReadonlySet<string>;
  relatedEventIds: ReadonlySet<string>;
  eventId: string;
  // A new event has no title, summary or understanding to keep.
  isNew: boolean;
}

export const isNewRef = (ref: string): boolean => ref.startsWith(NEW_PREFIX);

const checkClaims = (plan: WritePlan, context: PlanContext): string[] => {
  const errors: string[] = [];
  const seenRefs = new Set<string>();
  const carried = new Map<string, number>();
  for (const claim of plan.claims) {
    if (seenRefs.has(claim.ref)) {
      errors.push(`claim ref ${claim.ref} appears twice`);
    }
    seenRefs.add(claim.ref);
    if (isNewRef(claim.ref)) {
      if (!(claim.proposition && claim.modality)) {
        errors.push(`new claim ${claim.ref} needs a proposition and modality`);
      }
      if (claim.extracted.length === 0) {
        errors.push(`new claim ${claim.ref} carries no extracted claims`);
      }
    } else if (!context.existingClaimIds.has(claim.ref)) {
      errors.push(`claim ${claim.ref} is not a claim of this event`);
    }
    for (const ref of claim.extracted) {
      if (!context.incomingClaimRefs.has(ref)) {
        errors.push(`extracted claim ${ref} is unknown`);
      }
      carried.set(ref, (carried.get(ref) ?? 0) + 1);
    }
  }
  for (const ref of context.incomingClaimRefs) {
    const count = carried.get(ref) ?? 0;
    if (count !== 1) {
      errors.push(
        `extracted claim ${ref} must be carried by exactly one claim (found ${count})`
      );
    }
  }
  return errors;
};

// Every reference must exist in the event or be created within the same plan.
export const validatePlan = (
  plan: WritePlan,
  context: PlanContext
): string[] => {
  const errors = checkClaims(plan, context);
  const knownRefs = new Set([
    ...context.existingClaimIds,
    ...plan.claims.map((c) => c.ref),
  ]);
  for (const relation of plan.relations) {
    for (const ref of [relation.claim, relation.other]) {
      if (!knownRefs.has(ref)) {
        errors.push(`relation references unknown claim ${ref}`);
      }
    }
    if (relation.claim === relation.other) {
      errors.push(`relation links ${relation.claim} to itself`);
    }
  }
  const rewrites = Boolean(
    plan.understanding && plan.event.title && plan.event.summary
  );
  if (context.isNew && !rewrites) {
    errors.push("a new event needs a title, a summary and an understanding");
  } else if (plan.update.material && !plan.understanding) {
    errors.push("a material update needs a rewritten understanding");
  }
  for (const statement of plan.understanding?.statements ?? []) {
    for (const ref of statement.claims) {
      if (!knownRefs.has(ref)) {
        errors.push(`understanding references unknown claim ${ref}`);
      }
    }
  }
  for (const link of [...plan.links, ...plan.duplicate_of]) {
    if (link.event_id === context.eventId) {
      errors.push("an event cannot link to itself");
    } else if (!context.relatedEventIds.has(link.event_id)) {
      errors.push(`event ${link.event_id} is not among the related events`);
    }
  }
  return errors;
};
