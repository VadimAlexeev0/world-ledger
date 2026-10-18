import { describe, expect, it } from "vitest";

import { nameSpans } from "../src/process/known-entities";

describe("nameSpans", () => {
  it("finds names and the shorter names inside them", () => {
    const spans = nameSpans(
      "The Velorian Ministry of Defence said Aram Front fighters fled. Aram Front's leader spoke."
    );
    expect(spans.get("velorian ministry of defence")).toBe(1);
    expect(spans.get("ministry of defence")).toBe(1);
    expect(spans.get("aram front")).toBe(2);
    expect(spans.has("of defence")).toBe(false);
    expect(spans.has("the")).toBe(false);
  });

  it("skips words capitalized only because they open a sentence", () => {
    const spans = nameSpans("But the talks failed. In Aram, residents fled.");
    expect(spans.has("but")).toBe(false);
    expect(spans.has("in")).toBe(false);
    expect(spans.get("aram")).toBe(1);
  });
});
