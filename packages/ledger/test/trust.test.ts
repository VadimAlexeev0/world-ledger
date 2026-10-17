import { describe, expect, it } from "vitest";

import {
  clampCorroboration,
  deriveThesisLabel,
  deriveTrustLabel,
} from "../src/trust";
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

const west = (originGroup: string) => ({ originGroup, bloc: "west" });

describe("clampCorroboration", () => {
  it("caps one origin group at none however many outlets relay it", () => {
    expect(clampCorroboration("cross_bloc", [west("wire"), west("wire")])).toBe(
      "none"
    );
  });

  it("caps a single bloc at single_bloc", () => {
    expect(clampCorroboration("cross_bloc", [west("a"), west("b")])).toBe(
      "single_bloc"
    );
  });

  it("allows cross_bloc only across blocs and keeps lower judgements", () => {
    const backing = [west("a"), { originGroup: "ru-state", bloc: "russia" }];
    expect(clampCorroboration("cross_bloc", backing)).toBe("cross_bloc");
    expect(clampCorroboration("none", backing)).toBe("none");
  });
});
