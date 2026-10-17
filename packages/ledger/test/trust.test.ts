import { describe, expect, it } from "vitest";

import { deriveThesisLabel, deriveTrustLabel } from "../src/trust";
import type { Dimensions } from "../src/trust";

const base: Dimensions = {
  independent_corroboration: "single_bloc",
  evidence_proximity: "secondary",
  incentive_alignment: "neutral",
  contestation: "none",
  specificity: "medium",
  plausibility: "medium",
  contradicted_against_interest: false,
  provenance_health: "complete",
};

describe("deriveTrustLabel", () => {
  it("confirms cross-bloc, primary, specific, undisputed claims", () => {
    expect(
      deriveTrustLabel({
        ...base,
        independent_corroboration: "cross_bloc",
        evidence_proximity: "primary",
        specificity: "high",
      })
    ).toBe("confirmed");
  });

  it("never confirms vague claims by repetition", () => {
    expect(
      deriveTrustLabel({
        ...base,
        independent_corroboration: "cross_bloc",
        evidence_proximity: "primary",
        specificity: "low",
      })
    ).toBe("corroborated");
  });

  it("marks materially disputed claims contested", () => {
    expect(deriveTrustLabel({ ...base, contestation: "material" })).toBe(
      "contested"
    );
  });

  it("doubts self-serving implausible single-bloc claims", () => {
    expect(
      deriveTrustLabel({
        ...base,
        incentive_alignment: "self_serving",
        plausibility: "low",
        contestation: "high",
      })
    ).toBe("doubtful");
  });

  it("treats single origins as unverified unless against interest", () => {
    expect(
      deriveTrustLabel({ ...base, independent_corroboration: "none" })
    ).toBe("unverified");
    expect(
      deriveTrustLabel({
        ...base,
        independent_corroboration: "none",
        incentive_alignment: "against_interest",
        evidence_proximity: "official",
      })
    ).toBe("corroborated");
  });

  it("is symmetric: labels depend only on dimensions", () => {
    const a = { ...base, incentive_alignment: "self_serving" as const };
    expect(deriveTrustLabel(a)).toBe(deriveTrustLabel({ ...a }));
  });
});

describe("deriveThesisLabel", () => {
  it("contests theses with strong evidence on both sides", () => {
    expect(
      deriveThesisLabel([
        { relation: "supports", label: "corroborated" },
        { relation: "challenges", label: "confirmed" },
      ])
    ).toBe("contested");
  });

  it("starts unverified", () => {
    expect(
      deriveThesisLabel([{ relation: "supports", label: "unverified" }])
    ).toBe("unverified");
  });
});
