import type { VerifiedClaim } from "@world-ledger/ledger/extraction";
import { describe, expect, it } from "vitest";

import { buildPlan, unlinkedClaims } from "../src/ledger/write-plan";
import type { PlanInput, Relink } from "../src/ledger/write-plan";

const claim = (
  key: string,
  proposition: string,
  extra: Partial<VerifiedClaim> = {}
): VerifiedClaim => ({
  key,
  occurrence: "o1",
  proposition,
  modality: "fact",
  high_impact: null,
  self_attested: false,
  central: true,
  quantity: null,
  rival: null,
  durable: false,
  time_start: "2026-03-14",
  time_precision: "day",
  assertions: [],
  ...extra,
});

const input = (ref: string, extra: Partial<PlanInput> = {}): PlanInput => ({
  ref,
  documentId: `doc-${ref}`,
  sourceName: `Outlet ${ref}`,
  occurrenceSummary: `Summary from ${ref}`,
  background: false,
  impact: "medium",
  lowConfidence: false,
  links: [],
  seenAt: 0,
  material: false,
  headline: null,
  claims: [],
  ...extra,
});

const plan = (
  incoming: PlanInput[],
  relinks = new Map<string, Relink>(),
  isFirst = false
) =>
  buildPlan({
    current: { impact: "medium", boundaryConfidence: "high" },
    isFirst,
    existingIds: new Set(["cl_a", "cl_b"]),
    incoming,
    relinks,
  });

describe("buildPlan", () => {
  it("carries repeat coverage on existing claims, silently", () => {
    const result = plan([
      input("d1", {
        material: true,
        headline: "Nothing new",
        claims: [claim("c1", "A")],
        links: [{ key: "c1", sameAs: "cl_a", relation: null }],
      }),
    ]);
    expect(result.claims).toEqual([
      expect.objectContaining({ ref: "cl_a", extracted: ["d1/c1"] }),
    ]);
    expect(result.update).toMatchObject({ material: false, kind: "context" });
  });

  it("founds a new claim with its relation, and streams placement's headline", () => {
    const result = plan([
      input("d1", {
        material: true,
        headline: "Toll rises to 19",
        claims: [claim("c1", "At least 19 killed", { self_attested: true })],
        links: [
          {
            key: "c1",
            sameAs: null,
            relation: { kind: "refines", claimId: "cl_b" },
          },
        ],
      }),
    ]);
    expect(result.claims).toEqual([
      expect.objectContaining({
        ref: "new:d1/c1",
        proposition: "At least 19 killed",
        self_attested: true,
        extracted: ["d1/c1"],
      }),
    ]);
    expect(result.relations).toEqual([
      expect.objectContaining({
        claim: "new:d1/c1",
        other: "cl_b",
        kind: "refines",
      }),
    ]);
    expect(result.update).toEqual({
      material: true,
      kind: "claims",
      headline: "Toll rises to 19",
    });
  });

  it("prefers the report's top claim to a headline about the report", () => {
    const result = plan([
      input("d1", {
        material: true,
        headline: "Outlet d1 reports 1,800 arrests",
        claims: [claim("c1", "Police arrested 1,800 people")],
      }),
    ]);
    expect(result.update.headline).toBe("Police arrested 1,800 people");
  });

  it("joins claims placed in parallel through relinking", () => {
    const incoming = [
      input("d1", { claims: [claim("c1", "X said Y")] }),
      input("d2", { claims: [claim("c4", "X stated Y")] }),
    ];
    expect(
      unlinkedClaims(incoming, new Set(["cl_a"])).map((u) => u.ref)
    ).toEqual(["d1/c1", "d2/c4"]);
    const result = plan(
      incoming,
      new Map([["d2/c4", { sameAs: "d1/c1", relation: null }]])
    );
    expect(result.claims).toEqual([
      expect.objectContaining({
        ref: "new:d1/c1",
        extracted: ["d1/c1", "d2/c4"],
      }),
    ]);
  });

  it("ignores links to claims no longer on the event", () => {
    const result = plan([
      input("d1", {
        claims: [claim("c1", "A")],
        links: [{ key: "c1", sameAs: "cl_gone", relation: null }],
      }),
    ]);
    expect(result.claims.map((c) => c.ref)).toEqual(["new:d1/c1"]);
  });

  it("counts a redirected report only for a new high-impact claim", () => {
    const routine = plan([
      input("d1", { links: null, claims: [claim("c1", "A minor detail")] }),
    ]);
    expect(routine.update.material).toBe(false);
    const casualties = plan([
      input("d1", {
        links: null,
        claims: [
          claim("c1", "Two people were killed", { high_impact: "casualties" }),
        ],
      }),
    ]);
    expect(casualties.update).toMatchObject({
      material: true,
      headline: "Two people were killed",
    });
  });

  it("raises impact from news only, as material", () => {
    const fromRecap = plan([input("d1", { background: true, impact: "high" })]);
    expect(fromRecap.event.impact).toBe("medium");
    const fromNews = plan([input("d1", { impact: "high" })]);
    expect(fromNews.event.impact).toBe("high");
    expect(fromNews.update.material).toBe(true);
  });

  it("opens a new event with its occurrence summary", () => {
    const result = plan(
      [input("d1", { claims: [claim("c1", "A")], lowConfidence: true })],
      new Map(),
      true
    );
    expect(result.update.headline).toBe("Summary from d1");
    expect(result.event.boundary_confidence).toBe("low");
  });
});
