import { describe, expect, it } from "vitest";

import { diffLines } from "./diff";

// The prompt editor's difference (DESIGN.md §14.4): unchanged lines kept, removed and added ones
// marked, in order.

describe("a prompt part's difference", () => {
  it("is all the same when nothing changed", () => {
    expect(diffLines("a\nb", "a\nb")).toEqual([
      { kind: "same", text: "a" },
      { kind: "same", text: "b" },
    ]);
  });

  it("marks a replaced line as removed then added", () => {
    expect(diffLines("a\nb\nc", "a\nB\nc")).toEqual([
      { kind: "same", text: "a" },
      { kind: "removed", text: "b" },
      { kind: "added", text: "B" },
      { kind: "same", text: "c" },
    ]);
  });

  it("marks lines added at the end and removed at the start", () => {
    expect(diffLines("x\na", "a\ny")).toEqual([
      { kind: "removed", text: "x" },
      { kind: "same", text: "a" },
      { kind: "added", text: "y" },
    ]);
  });
});
