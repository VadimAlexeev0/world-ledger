import { describe, expect, it } from "vitest";

import { claimTimeOf, formatClaimTime, timesApart } from "../src/claim-time";

describe("timesApart", () => {
  it("sets apart claims a full day or more apart", () => {
    expect(
      timesApart(
        claimTimeOf("2026-03-14", "day"),
        claimTimeOf("2026-03-16", "day")
      )
    ).toBe(true);
  });

  it("keeps adjacent days together: one night reads as either", () => {
    expect(
      timesApart(
        claimTimeOf("2026-03-14", "day"),
        claimTimeOf("2026-03-15", "day")
      )
    ).toBe(false);
  });

  it("lets a coarse time cover the days inside it", () => {
    expect(
      timesApart(
        claimTimeOf("2026-03-01", "month"),
        claimTimeOf("2026-03-20", "day")
      )
    ).toBe(false);
    expect(
      timesApart(
        claimTimeOf("2026-01-01", "month"),
        claimTimeOf("2026-03-20", "day")
      )
    ).toBe(true);
  });

  it("never sets apart an undated claim", () => {
    expect(
      timesApart(claimTimeOf(null, null), claimTimeOf("2026-03-16", "day"))
    ).toBe(false);
  });
});

describe("formatClaimTime", () => {
  it("shows a time to its precision", () => {
    expect(formatClaimTime(claimTimeOf("2026-10-17", "day"))).toBe(
      "2026-10-17"
    );
    expect(formatClaimTime(claimTimeOf("2026-10-01", "month"))).toBe("2026-10");
    expect(formatClaimTime(claimTimeOf("2026-10-17T14:30:00Z", "minute"))).toBe(
      "2026-10-17T14:30Z"
    );
    expect(formatClaimTime(claimTimeOf("not a date", "day"))).toBe("undated");
  });
});
