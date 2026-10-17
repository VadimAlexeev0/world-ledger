import type { VerifiedExtraction } from "@world-ledger/ledger/extraction";
import { describe, expect, it } from "vitest";

import { scoreExtraction, scoreMatching } from "../src/scorers";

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
