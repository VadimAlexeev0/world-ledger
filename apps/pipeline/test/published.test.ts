import { describe, expect, it } from "vitest";

import { plausiblePublished } from "../src/ingest/published";

describe("a publication time", () => {
  const seen = new Date("2026-10-21T17:00:00Z");

  it("stands when it is before the item was seen, or within the clocks' skew", () => {
    const before = new Date("2026-10-21T16:41:00Z");
    expect(plausiblePublished(before, seen)).toBe(before);
    const skewed = new Date("2026-10-21T17:05:00Z");
    expect(plausiblePublished(skewed, seen)).toBe(skewed);
    expect(plausiblePublished(null, seen)).toBeNull();
  });

  it("gives way to the sighting when a source labels its local time as UTC", () => {
    // The Wire's sitemap: 22:25 in India, stamped +00:00.
    expect(
      plausiblePublished(new Date("2026-10-21T22:25:00+00:00"), seen)
    ).toBe(seen);
  });
});
