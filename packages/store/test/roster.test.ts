import { identityKey } from "@world-ledger/ledger/keys";
import { describe, expect, it } from "vitest";

import { namePhrases } from "../src/roster";

const finds = (text: string) => {
  const keys = namePhrases(text);
  return (name: string) => keys.has(identityKey(name));
};

describe("namePhrases", () => {
  it("finds names with their joiners, and the parts of each", () => {
    const has = finds(
      "The Russian Ministry of Defence said drones hit St. Petersburg on Monday."
    );
    expect(has("Russian Ministry of Defense")).toBe(true);
    expect(has("Ministry of Defence")).toBe(true);
    expect(has("St. Petersburg")).toBe(true);
    expect(has("Defence said")).toBe(false);
  });

  it("does not run a name across punctuation or a sentence end", () => {
    const has = finds("He met Netanyahu. Trump spoke, Israel listened.");
    expect(has("Netanyahu")).toBe(true);
    expect(has("Netanyahu Trump")).toBe(false);
    expect(has("Trump spoke")).toBe(false);
    expect(has("Trump Israel")).toBe(false);
  });

  it("keeps acronyms and words of scripts without case", () => {
    const has = finds("The U.S. and NATO met. قال الحوثيون إن");
    expect(has("US")).toBe(true);
    expect(has("NATO")).toBe(true);
    expect(has("الحوثيون")).toBe(true);
  });
});
