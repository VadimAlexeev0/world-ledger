import { describe, expect, it } from "vitest";

import {
  clampCorroboration,
  deriveRelationLabel,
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
  enemy_losses: false,
  provenance_health: "complete",
};

describe("a belligerent's count of its enemy's losses (rules-6)", () => {
  // Ukraine's General Staff on Russian losses, 8 Dec 2026; Moscow's counts of Kyiv's losses alike.
  const count: Dimensions = {
    ...base,
    enemy_losses: true,
    independent_corroboration: "none",
    evidence_proximity: "official",
    incentive_alignment: "self_serving",
    plausibility: "medium",
  };

  it("starts doubtful, however plausible, and even when judged self-attested", () => {
    expect(deriveTrustLabel(count)).toBe("doubtful");
    expect(deriveTrustLabel({ ...count, plausibility: "high" })).toBe(
      "doubtful"
    );
    expect(deriveTrustLabel({ ...count, self_attested: true })).toBe(
      "doubtful"
    );
  });

  it("rises with independent support by the usual rules, with no ceiling", () => {
    expect(
      deriveTrustLabel({ ...count, independent_corroboration: "single_bloc" })
    ).toBe("one_bloc");
    expect(
      deriveTrustLabel({ ...count, independent_corroboration: "cross_bloc" })
    ).toBe("corroborated");
    expect(
      deriveTrustLabel({
        ...count,
        independent_corroboration: "cross_bloc",
        evidence_proximity: "primary",
        specificity: "high",
      })
    ).toBe("confirmed");
  });

  it("stands on an admission by the side that took the losses", () => {
    expect(
      deriveTrustLabel({ ...count, incentive_alignment: "against_interest" })
    ).toBe("corroborated");
  });

  it("leaves a party's toll of its own people to the usual rules", () => {
    expect(deriveTrustLabel({ ...count, enemy_losses: false })).toBe(
      "unverified"
    );
  });
});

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

describe("rules-5: one bloc", () => {
  it("shows support from one bloc only as one_bloc", () => {
    expect(deriveTrustLabel(base)).toBe("one_bloc");
    expect(
      deriveTrustLabel({ ...base, independent_corroboration: "cross_bloc" })
    ).toBe("corroborated");
  });

  it("exempts a party's own statement or act, which any reporter can witness", () => {
    expect(deriveTrustLabel({ ...base, self_attested: true })).toBe(
      "corroborated"
    );
  });

  it("lets a credible admission against interest stand above one bloc", () => {
    expect(
      deriveTrustLabel({
        ...base,
        incentive_alignment: "against_interest",
        evidence_proximity: "official",
      })
    ).toBe("corroborated");
  });

  it("keeps disputes and doubts above one bloc", () => {
    expect(deriveTrustLabel({ ...base, contestation: "material" })).toBe(
      "contested"
    );
  });
});

describe("deriveRelationLabel", () => {
  it("holds with established backing and no established dispute", () => {
    expect(
      deriveRelationLabel([
        { stance: "backs", label: "corroborated" },
        { stance: "disputes", label: "unverified" },
      ])
    ).toBe("corroborated");
  });

  it("is contested when established claims back and dispute it", () => {
    expect(
      deriveRelationLabel([
        { stance: "backs", label: "confirmed" },
        { stance: "disputes", label: "corroborated" },
      ])
    ).toBe("contested");
  });

  it("is doubtful when an established dispute outweighs its backing", () => {
    expect(
      deriveRelationLabel([
        { stance: "backs", label: "unverified" },
        { stance: "disputes", label: "corroborated" },
      ])
    ).toBe("doubtful");
  });

  it("follows its best backing otherwise", () => {
    expect(
      deriveRelationLabel([
        { stance: "backs", label: "unverified" },
        { stance: "backs", label: "one_bloc" },
      ])
    ).toBe("one_bloc");
    expect(deriveRelationLabel([{ stance: "backs", label: "contested" }])).toBe(
      "contested"
    );
    expect(deriveRelationLabel([])).toBe("unverified");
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
