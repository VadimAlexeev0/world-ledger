import { describe, expect, it } from "vitest";

import { validatePlan } from "../src/plan";
import type { WritePlan } from "../src/plan";

const plan: WritePlan = {
  event: {
    title: "t",
    summary: "s",
    impact: "low",
    boundary_confidence: "high",
  },
  claims: [
    {
      ref: "new:strike",
      proposition: "A strike hit X",
      modality: "fact",
      high_impact: null,
      durable: false,
      extracted: ["d1/c1", "d2/c1"],
    },
    {
      ref: "claim_1",
      proposition: null,
      modality: null,
      high_impact: null,
      durable: false,
      extracted: ["d2/c2"],
    },
  ],
  relations: [
    {
      claim: "new:strike",
      other: "claim_1",
      kind: "contradicts",
      rationale: "r",
    },
  ],
  understanding: {
    statements: [{ text: "x", claims: ["new:strike"] }],
    open_questions: [],
    analysis: null,
  },
  update: { material: true, kind: "claims", headline: "h" },
  links: [
    { event_id: "ev_2", type: "follows", rationale: "r", confidence: "high" },
  ],
  topics: [],
  duplicate_of: [],
};

const context = {
  eventId: "ev_1",
  existingClaimIds: new Set(["claim_1"]),
  incomingClaimRefs: new Set(["d1/c1", "d2/c1", "d2/c2"]),
  relatedEventIds: new Set(["ev_2"]),
};

describe("validatePlan", () => {
  it("accepts a consistent plan", () => {
    expect(validatePlan(plan, context)).toEqual([]);
  });

  it("requires every extracted claim to be carried exactly once", () => {
    const errors = validatePlan(
      { ...plan, claims: plan.claims.slice(0, 1) },
      context
    );
    expect(errors.some((e) => e.includes("d2/c2"))).toBe(true);
  });

  it("rejects unknown references", () => {
    const errors = validatePlan(
      {
        ...plan,
        links: [
          {
            ...(plan.links[0] as (typeof plan.links)[number]),
            event_id: "ev_9",
          },
        ],
      },
      context
    );
    expect(errors).toContain("event ev_9 is not among the related events");
  });
});
