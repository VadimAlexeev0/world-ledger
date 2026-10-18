import { identityKey } from "@world-ledger/ledger/keys";
import { describe, expect, it } from "vitest";

import { nameSpans } from "../src/process/known-entities";

describe("nameSpans", () => {
  it("finds names and the shorter names inside them", () => {
    const spans = nameSpans(
      "The Velorian Ministry of Defence said Aram Front fighters fled. Aram Front's leader spoke."
    );
    expect(spans.get(identityKey("Velorian Ministry of Defence"))).toBe(1);
    expect(spans.get(identityKey("Ministry of Defence"))).toBe(1);
    expect(spans.get(identityKey("Aram Front"))).toBe(2);
    expect(spans.has("")).toBe(false);
  });

  it("skips words capitalized only because they open a sentence", () => {
    const spans = nameSpans("But the talks failed. In Aram, residents fled.");
    expect(spans.has("but")).toBe(false);
    expect(spans.has("in")).toBe(false);
    expect(spans.get("aram")).toBe(1);
  });

  it("lets a name end in a lowercase word", () => {
    const spans = nameSpans(
      "The Velorian-led coalition said Egypt's parliament met."
    );
    expect(spans.has(identityKey("Velorian-led coalition"))).toBe(true);
    expect(spans.has(identityKey("Egypt parliament"))).toBe(true);
  });
});
