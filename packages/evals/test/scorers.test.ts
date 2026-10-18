import type { VerifiedExtraction } from "@world-ledger/ledger/extraction";
import { describe, expect, it } from "vitest";

import {
  scoreExtraction,
  scoreAssessment,
  scoreIntegration,
  scoreMatching,
  scoreSymmetry,
} from "../src/scorers";

const assertion = (start: number, end: number, actor: string) => ({
  actor_mention: null,
  actor_label: actor,
  relay_chain: [],
  stance: "asserts" as const,
  span: "x",
  span_english: null,
  span_start: start,
  span_end: end,
});

const claimAt = (key: string, start: number, end: number, actor: string) => ({
  key,
  occurrence: "o1",
  proposition: key,
  modality: "fact" as const,
  high_impact: null,
  durable: false,
  assertions: [assertion(start, end, actor)],
});

const extraction = (
  claims: ReturnType<typeof claimAt>[]
): VerifiedExtraction => ({
  mentions: [],
  occurrences: [],
  claims,
});

describe("scoreExtraction", () => {
  it("matches claims by span overlap and scores attribution", () => {
    const gold = extraction([
      claimAt("a", 0, 100, "Velorian ministry"),
      claimAt("b", 200, 300, "Kestrian army"),
    ]);
    const predicted = extraction([
      claimAt("x", 10, 100, "the Velorian ministry"),
      claimAt("y", 500, 600, "someone"),
    ]);
    const score = scoreExtraction(gold, predicted, { total: 4, dropped: 1 });
    expect(score.matchedClaims).toBe(1);
    expect(score.claimRecall).toBe(0.5);
    expect(score.claimPrecision).toBe(0.5);
    expect(score.spanValidity).toBe(0.75);
    expect(score.attributionPrecision).toBe(1);
  });
});

describe("scoreMatching", () => {
  it("scores pairwise agreement and duplicates", () => {
    const gold = [
      { bundleId: "b", documentId: "d1", eventGroup: "g1" },
      { bundleId: "b", documentId: "d2", eventGroup: "g1" },
      { bundleId: "b", documentId: "d3", eventGroup: "g2" },
    ];
    const events = new Map([
      ["d1", new Set(["e1"])],
      ["d2", new Set(["e2"])],
      ["d3", new Set(["e3"])],
    ]);
    const score = scoreMatching(gold, events);
    expect(score.pairRecall).toBe(0);
    expect(score.duplicateRate).toBe(0.5);
  });
});

describe("scoreIntegration", () => {
  it("measures consolidation and competing-claim preservation", () => {
    const score = scoreIntegration([
      {
        goldClaims: 10,
        ledgerClaims: 6,
        adversarial: true,
        competingRelations: 2,
      },
      {
        goldClaims: 4,
        ledgerClaims: 4,
        adversarial: true,
        competingRelations: 0,
      },
      {
        goldClaims: 3,
        ledgerClaims: 0,
        adversarial: false,
        competingRelations: 0,
      },
    ]);
    expect(score.groups).toBe(2);
    expect(score.consolidation).toBeCloseTo(10 / 14);
    expect(score.competingPreserved).toBe(0.5);
  });
});

describe("scoreSymmetry", () => {
  it("is zero for identical label distributions and reports the worst pair", () => {
    const score = scoreSymmetry([
      {
        bundleId: "a",
        mirrorId: "b",
        labels: ["doubtful", "contested"],
        mirrorLabels: ["contested", "doubtful"],
      },
      {
        bundleId: "c",
        mirrorId: "d",
        labels: ["confirmed"],
        mirrorLabels: ["doubtful"],
      },
      { bundleId: "e", mirrorId: "f", labels: [], mirrorLabels: ["doubtful"] },
    ]);
    expect(score.pairs).toBe(2);
    expect(score.meanGap).toBe(0.5);
    expect(score.worst).toEqual({ bundleId: "c", mirrorId: "d", gap: 1 });
  });
});

describe("scoreAssessment", () => {
  it("scores agreement over assessed claims and flags overconfidence", () => {
    const score = scoreAssessment([
      { expected: "corroborated", actual: "corroborated" },
      { expected: "unverified", actual: "confirmed" },
      { expected: "contested", actual: "doubtful" },
      { expected: "confirmed", actual: null },
    ]);
    expect(score.labelled).toBe(4);
    expect(score.assessed).toBe(3);
    expect(score.agreement).toBeCloseTo(1 / 3);
    expect(score.overconfidenceRate).toBeCloseTo(1 / 3);
  });
});
