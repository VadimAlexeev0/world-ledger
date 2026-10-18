import { describe, expect, it } from "vitest";

import { isAdmitted } from "../src/process/triage";

describe("isAdmitted", () => {
  const base = {
    newsworthy: true,
    reason: "r",
    family: "politics",
    impact: "medium",
  } as const;
  it("admits newsworthy documents above low impact", () => {
    expect(isAdmitted(base)).toBe(true);
    expect(isAdmitted({ ...base, impact: "low" })).toBe(false);
    expect(isAdmitted({ ...base, newsworthy: false })).toBe(false);
  });
});
