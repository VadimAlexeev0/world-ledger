import { describe, expect, it } from "vitest";

import { meterHold } from "../src/harness/commandcode-meters";
import type { CommandCodeMeters } from "../src/harness/commandcode-meters";

// operations.md: readers wait while Command Code's plan has no room, instead of failing.
const meters = (
  over: Partial<{ monthly: number; fiveHour: number; weekly: number }> = {}
): CommandCodeMeters => ({
  credits: {
    monthlyCredits: over.monthly ?? 43,
    purchasedCredits: 0,
    freeCredits: 0,
  },
  windowLimits: {
    limited: true,
    exceeded: null,
    fiveHour: {
      used: over.fiveHour ?? 0.3,
      cap: 14,
      exceeded: false,
      resetAt: 10,
    },
    weekly: { used: over.weekly ?? 5, cap: 35, exceeded: false, resetAt: 20 },
  },
});

describe("Command Code's meters", () => {
  it("hold nothing with credit and room on both windows", () => {
    expect(meterHold(meters())).toEqual({ held: false });
  });

  it("hold readers within a dollar of a window's cap, until it resets", () => {
    expect(meterHold(meters({ fiveHour: 13.2 }))).toEqual({
      held: true,
      reason: "the five-hour window is spent",
      until: 10,
    });
    expect(meterHold(meters({ weekly: 34.5 }))).toMatchObject({ until: 20 });
  });

  it("hold readers once the month's credit is spent", () => {
    expect(meterHold(meters({ monthly: 0.4 }))).toMatchObject({
      held: true,
      until: null,
    });
  });
});
