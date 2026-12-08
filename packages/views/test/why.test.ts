import { deriveTrustLabel } from "@world-ledger/domain/trust";
import type { Dimensions } from "@world-ledger/domain/trust";
import { describe, expect, it } from "vitest";

import { whyView } from "../src/views/why";
import { dimensionLines, labelReason } from "../src/why";

// "Why this label": the rule sentence matches the label the rules derive, and the dimensions read
// in plain words.

const base: Dimensions = {
  self_attested: false,
  independent_corroboration: "cross_bloc",
  evidence_proximity: "primary",
  incentive_alignment: "neutral",
  contestation: "none",
  specificity: "high",
  plausibility: "high",
  contradicted_against_interest: false,
  enemy_losses: false,
  provenance_health: "complete",
};

const reasonFor = (d: Dimensions) => labelReason(deriveTrustLabel(d), d);

describe("why a count of enemy losses is doubtful", () => {
  it("says it is one side's count nobody else supports, and names the kind of claim", () => {
    const d: Dimensions = {
      ...base,
      enemy_losses: true,
      independent_corroboration: "none",
      incentive_alignment: "self_serving",
      plausibility: "medium",
    };
    expect(reasonFor(d)).toContain(
      "one side’s count of its enemy’s losses, which nobody else supports yet"
    );
    expect(
      dimensionLines(d).find((l) => l.key === "self_attested")?.value
    ).toBe("A side’s count of its enemy’s losses in a war it is fighting");
  });
});

describe("why this label", () => {
  it("names the rule each label came from", () => {
    expect(deriveTrustLabel(base)).toBe("confirmed");
    expect(reasonFor({ ...base, provenance_health: "broken" })).toMatch(
      /broken/u
    );
    expect(reasonFor({ ...base, contestation: "high" })).toMatch(/high/u);
    expect(reasonFor({ ...base, contradicted_against_interest: true })).toMatch(
      /reason to agree/u
    );
    expect(
      reasonFor({ ...base, independent_corroboration: "single_bloc" })
    ).toMatch(/one bloc/u);
    expect(reasonFor({ ...base, independent_corroboration: "none" })).toMatch(
      /No independent source/u
    );
  });

  it("says what a corroborated claim lacks for confirmation", () => {
    const d: Dimensions = {
      ...base,
      evidence_proximity: "official",
      specificity: "medium",
    };
    expect(deriveTrustLabel(d)).toBe("corroborated");
    expect(labelReason("corroborated", d)).toBe(
      "Independent sources support it. Confirmation would also need primary or witness evidence, high specificity."
    );
    expect(reasonFor({ ...base, self_attested: true })).toMatch(
      /never more than corroborated/u
    );
  });

  it("reads a self-attested claim's evidence as its own statement", () => {
    const lines = dimensionLines({ ...base, self_attested: true });
    expect(lines.find((l) => l.key === "evidence_proximity")?.value).toBe(
      "Primary: its own statement or act"
    );
    expect(lines.some((l) => l.key === "contradicted_against_interest")).toBe(
      false
    );
    expect(
      dimensionLines({
        ...base,
        self_attested: true,
        incentive_alignment: "self_serving",
      }).find((l) => l.key === "incentive_alignment")?.value
    ).toMatch(/set aside/u);
  });

  it("shows an unjudged claim as not yet judged, with nothing judged", () => {
    const view = whyView({ id: "cl_1", proposition: "P", label: null }, []);
    expect(view).toMatchObject({ standing: "unjudged", judged: null });
  });
});
