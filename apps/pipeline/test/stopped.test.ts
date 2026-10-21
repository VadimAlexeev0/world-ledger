import { describe, expect, it } from "vitest";

import { stoppedBy } from "../src/stopped";

describe("stoppedBy", () => {
  it("leads with what the database said, then the query that failed", () => {
    const error = new Error("Failed query: select 1", {
      cause: new Error("D1_ERROR: database is locked"),
    });
    expect(stoppedBy(error)).toBe(
      "stopped: D1_ERROR: database is locked ← Failed query: select 1"
    );
  });

  it("keeps a plain error and anything thrown as it is", () => {
    expect(stoppedBy(new Error("fetch failed"))).toBe("stopped: fetch failed");
    expect(stoppedBy("gone")).toBe("stopped: gone");
  });
});
