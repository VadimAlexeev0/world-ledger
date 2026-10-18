import { describe, expect, it } from "vitest";

import { needsJudgement } from "../src/tasks/assess";
import type { ClaimBasis } from "../src/tasks/assess";

const assertionFrom = (
  speaker: string,
  originGroup: string,
  bloc: string,
  stance = "asserts"
) =>
  ({
    stance,
    speaker,
    reporter: originGroup,
    originGroup,
    bloc,
  }) as ClaimBasis["assertions"][number];

const basis = (
  over: Partial<ClaimBasis["claim"]>,
  assertions: ClaimBasis["assertions"],
  competing: ClaimBasis["competing"] = [],
  judgedSelfAttested: boolean | null = null
) =>
  ({
    claim: { highImpact: null, modality: "fact", selfAttested: false, ...over },
    assertions,
    competing,
    judged:
      judgedSelfAttested === null
        ? null
        : { dimensions: { self_attested: judgedSelfAttested }, incentives: [] },
  }) as unknown as ClaimBasis;

describe("needsJudgement", () => {
  const single = [assertionFrom("ministry", "uk-bbc", "west")];
  it("leaves a single-origin routine claim to rules", () => {
    expect(needsJudgement(basis({}, single))).toBe(false);
  });

  it("judges high-impact claims, allegations, denials and competing accounts", () => {
    expect(needsJudgement(basis({ highImpact: "casualties" }, single))).toBe(
      true
    );
    expect(needsJudgement(basis({ modality: "allegation" }, single))).toBe(
      true
    );
    expect(
      needsJudgement(
        basis({}, [
          ...single,
          assertionFrom("army", "ru-state", "russia", "denies"),
        ])
      )
    ).toBe(true);
    expect(
      needsJudgement(
        basis({}, single, [
          { id: "cl_x", proposition: "p", kind: "competes", label: null },
        ])
      )
    ).toBe(true);
  });

  it("judges claims that could reach confirmed, unless self-attested", () => {
    const crossBloc = [
      assertionFrom("ministry", "uk-bbc", "west"),
      assertionFrom("witness", "ru-state", "russia"),
    ];
    expect(needsJudgement(basis({}, crossBloc))).toBe(true);
    expect(needsJudgement(basis({ selfAttested: true }, crossBloc))).toBe(
      false
    );
  });

  it("follows the assessor's earlier call on self-attestation over extraction's", () => {
    const crossBloc = [
      assertionFrom("ministry", "uk-bbc", "west"),
      assertionFrom("witness", "ru-state", "russia"),
    ];
    expect(needsJudgement(basis({}, crossBloc, [], true))).toBe(false);
    expect(
      needsJudgement(basis({ selfAttested: true }, crossBloc, [], false))
    ).toBe(true);
  });
});
