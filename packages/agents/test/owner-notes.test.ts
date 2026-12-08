import { describe, expect, it } from "vitest";

import { ownerNotesBlock } from "../src/learning/owner-notes";

// "Redo with my note" (LEARNING-PLAN.md §4): the owner's words reach the editor after its opening,
// quoted, with the rules still above them; no notes, no block.

describe("the owner's notes", () => {
  it("add nothing when there are none", () => {
    expect(ownerNotesBlock([])).toBe("");
  });

  it("quote each note on one line, under the rules", () => {
    const block = ownerNotesBlock([
      "The headline\nsays Doha; it was Abu Dhabi",
    ]);
    expect(block).toContain('- "The headline says Doha; it was Abu Dhabi"');
    expect(block).toContain("the rules still hold");
  });
});
