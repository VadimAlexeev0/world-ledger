import { describe, expect, it } from "vitest";

import { pausedNote } from "../src/format";

const NOW = Date.UTC(2026, 11, 8, 14, 30);

describe("pausedNote", () => {
  it("says nothing while the ledger is live", () => {
    expect(
      pausedNote({ live: true, asOf: Date.UTC(2026, 9, 21) }, NOW)
    ).toBeNull();
  });

  it("says nothing of a ledger that holds no story", () => {
    expect(pausedNote({ live: false, asOf: null }, NOW)).toBeNull();
  });

  it("names the day the newest story last moved", () => {
    expect(
      pausedNote({ live: false, asOf: Date.UTC(2026, 9, 21, 19, 5) }, NOW)
    ).toBe("The ledger is paused. Showing the record as of 21 Oct.");
  });

  it("gives the year once it has passed", () => {
    expect(
      pausedNote({ live: false, asOf: Date.UTC(2025, 9, 21, 19, 5) }, NOW)
    ).toBe("The ledger is paused. Showing the record as of 21 Oct 2025.");
  });

  it("gives the time when that was today", () => {
    expect(
      pausedNote({ live: false, asOf: Date.UTC(2026, 11, 8, 9, 2) }, NOW)
    ).toBe("The ledger is paused. Showing the record as of 09:02 UTC.");
  });
});
