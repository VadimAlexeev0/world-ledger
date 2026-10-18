import { describe, expect, it } from "vitest";

import {
  clampCorroboration,
  deriveThesisLabel,
  deriveTrustLabel,
  speakerKey,
} from "../src/trust";
import type { Dimensions } from "../src/trust";

const base: Dimensions = {
  self_attested: false,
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
  it("treats a party's own statement as primary evidence that it was made", () => {
    const announcement: Dimensions = {
      ...base,
      evidence_proximity: "official",
      incentive_alignment: "self_serving",
      plausibility: "low",
    };
    expect(deriveTrustLabel(announcement)).toBe("doubtful");
    expect(deriveTrustLabel({ ...announcement, self_attested: true })).toBe(
      "corroborated"
    );
    const widelyReported: Dimensions = {
      ...announcement,
      self_attested: true,
      independent_corroboration: "cross_bloc",
      specificity: "high",
      plausibility: "high",
    };
    expect(deriveTrustLabel(widelyReported)).toBe("corroborated");
  });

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

const west = (
  originGroup: string,
  speaker = originGroup,
  reporter = originGroup
) => ({
  originGroup,
  bloc: "west",
  speaker,
  reporter,
});

describe("clampCorroboration", () => {
  it("caps one origin group at none however many outlets relay it", () => {
    expect(
      clampCorroboration("cross_bloc", [west("wire", "a"), west("wire", "b")])
    ).toBe("none");
  });

  it("caps one speaker at none however many origin groups carry it", () => {
    const ministry = [
      west("a", "ent_ministry"),
      {
        originGroup: "ru-state",
        bloc: "russia",
        speaker: "ent_ministry",
        reporter: "tass",
      },
    ];
    expect(clampCorroboration("cross_bloc", ministry)).toBe("none");
  });

  it("counts independent reporters of a self-attested statement", () => {
    const ministry = [
      west("a", "ent_ministry"),
      {
        originGroup: "ru-state",
        bloc: "russia",
        speaker: "ent_ministry",
        reporter: "tass",
      },
    ];
    expect(clampCorroboration("cross_bloc", ministry, true)).toBe("cross_bloc");
    const wire = [
      west("a", "ent_ministry", "reuters"),
      west("b", "ent_ministry", "reuters"),
    ];
    expect(clampCorroboration("cross_bloc", wire, true)).toBe("none");
  });

  it("caps a single bloc at single_bloc", () => {
    expect(clampCorroboration("cross_bloc", [west("a"), west("b")])).toBe(
      "single_bloc"
    );
  });

  it("allows cross_bloc only across blocs and keeps lower judgements", () => {
    const backing = [
      west("a"),
      {
        originGroup: "ru-state",
        bloc: "russia",
        speaker: "ent_other",
        reporter: "tass",
      },
    ];
    expect(clampCorroboration("cross_bloc", backing)).toBe("cross_bloc");
    expect(clampCorroboration("none", backing)).toBe("none");
  });
});

const chain = (...labels: string[]) => labels.map((label) => ({ label }));

describe("speakerKey", () => {
  it("uses the resolved actor", () => {
    expect(
      speakerKey({ actorEntityId: "ent_1", relayChain: chain("X", "BBC") })
    ).toBe("ent_1");
  });

  it("ties anonymous speakers to the reporter that first carried them", () => {
    const viaWire = (outlet: string) =>
      speakerKey({
        actorEntityId: null,
        relayChain: chain("Senior officials", "Reuters", outlet),
      });
    expect(viaWire("Dawn")).toBe(viaWire("SCMP"));
    expect(
      speakerKey({
        actorEntityId: null,
        relayChain: chain("Senior officials", "BBC"),
      })
    ).not.toBe(viaWire("Dawn"));
  });

  it("matches a named unresolved actor by name across outlets", () => {
    expect(
      speakerKey({
        actorEntityId: null,
        relayChain: chain("The Velorian Defence Ministry", "TASS"),
      })
    ).toBe(
      speakerKey({
        actorEntityId: null,
        relayChain: chain("the velorian defence ministry", "BBC"),
      })
    );
  });
});
