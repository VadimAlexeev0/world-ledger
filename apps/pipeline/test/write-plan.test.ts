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

const assertion = (
  actor: string,
  stance: VerifiedClaim["assertions"][number]["stance"]
): VerifiedClaim["assertions"][number] => ({
  actor_mention: null,
  actor_label: actor,
  relay_chain: [],
  stance,
  span: "",
  span_english: null,
  span_start: 0,
  span_end: 0,
});

const input = (ref: string, extra: Partial<PlanInput> = {}): PlanInput => ({
  ref,
  documentId: `doc-${ref}`,
  sourceName: `Outlet ${ref}`,
  occurrenceSummary: `Summary from ${ref}`,
  occurrenceHeadline: `Headline from ${ref}`,
  background: false,
  scheduled: false,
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

  it("opens a new event with its occurrence headline", () => {
    const result = plan(
      [input("d1", { claims: [claim("c1", "A")], lowConfidence: true })],
      new Map(),
      true
    );
    expect(result.update.headline).toBe("Headline from d1");
    expect(result.event.boundary_confidence).toBe("low");
  });

  it("names who asserts a fact or allegation the stream entry is built from", () => {
    const alleged = plan([
      input("d1", {
        material: true,
        claims: [
          claim("c1", "Kestria shelled the town", {
            modality: "allegation",
            assertions: [assertion("Veloria's defence ministry", "asserts")],
          }),
        ],
      }),
    ]);
    expect(alleged.update.headline).toBe(
      "Veloria's defence ministry: Kestria shelled the town"
    );
    const ownVoice = plan([
      input("d1", {
        material: true,
        claims: [
          claim("c1", "The bridge reopened", {
            assertions: [assertion("Outlet d1", "asserts")],
          }),
        ],
      }),
    ]);
    expect(ownVoice.update.headline).toBe("The bridge reopened");
  });

  it("marks a claim central when any report it carries leads with it, and keeps the first figure", () => {
    const toll = {
      value: 19,
      upper: null,
      bound: "at_least",
      measure: "killed",
    } as const;
    const result = plan(
      [
        input("d1", { claims: [claim("c1", "19 killed", { central: false })] }),
        input("d2", { claims: [claim("c2", "19 dead", { quantity: toll })] }),
      ],
      new Map([["d2/c2", { sameAs: "d1/c1", relation: null }]])
    );
    expect(result.claims).toEqual([
      expect.objectContaining({
        ref: "new:d1/c1",
        central: true,
        quantity: toll,
      }),
    ]);
  });

  it("relates rival accounts one report gives of the same moment", () => {
    const result = plan([
      input("d1", {
        material: true,
        claims: [
          claim("c1", "The strike hit a fuel depot"),
          claim("c2", "The strike hit a logistics hub", {
            rival: { claim: "c1", kind: "competes" },
          }),
          claim("c3", "The depot burned for a week", {
            time_start: "2026-03-21",
            rival: { claim: "c1", kind: "contradicts" },
          }),
        ],
      }),
    ]);
    expect(result.relations).toEqual([
      expect.objectContaining({
        claim: "new:d1/c2",
        other: "new:d1/c1",
        kind: "competes",
      }),
    ]);
  });

  it("relates rivals already on the event without making repeat coverage news", () => {
    const result = plan([
      input("d1", {
        material: true,
        claims: [
          claim("c1", "A"),
          claim("c2", "B", { rival: { claim: "c1", kind: "contradicts" } }),
        ],
        links: [
          { key: "c1", sameAs: "cl_a", relation: null },
          { key: "c2", sameAs: "cl_b", relation: null },
        ],
      }),
    ]);
    expect(result.relations).toEqual([
      expect.objectContaining({ claim: "cl_b", other: "cl_a" }),
    ]);
    expect(result.update).toMatchObject({ material: false, kind: "context" });
  });
});
