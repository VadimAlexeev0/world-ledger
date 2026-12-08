import type { AgentSpec } from "@world-ledger/agents/harness/session";
import type { ReaderResult } from "@world-ledger/agents/reader/checks";
import type { CandidateEvent } from "@world-ledger/agents/reader/ports";
import type { FilingConflict } from "@world-ledger/store/filing/types";
import { describe, expect, it } from "vitest";

import { renderConflict } from "../src/reader/reopen";

// In the seeded trial ledger, a reader that opened a story beside another reader's story on the
// same news was shown that story's events but told only how to attach to them, and kept its own
// story (FINDINGS.md §4).

const spec = {
  phases: [{ name: "check", submit: { name: "submit_check" } }],
} as unknown as AgentSpec<unknown>;

const occurrence = (key: string, headline: string) => ({
  key,
  headline,
  time: { start: Date.UTC(2026, 9, 17), precision: "day" },
});

const result = (
  occurrences: ReaderResult["file"]["occurrences"]
): ReaderResult =>
  ({
    read: {
      occurrences: [
        occurrence("o1", "Saudi Arabia intercepts drone wave"),
        occurrence("o2", "Egypt offers to defend Saudi Arabia"),
      ],
    },
    file: { occurrences },
  }) as unknown as ReaderResult;

const event = {
  id: "ev_a",
  headline: "Sisi says Egypt ready to defend Saudi Arabia",
  start: Date.UTC(2026, 9, 17),
  precision: "day",
  place: null,
  storyId: "st_a",
  storyTitle: "Egypt considers troop deployment to defend Saudi Arabia",
  why: "filed while you worked; shares Saudi Arabia; same day",
  claims: [],
  moreClaims: 0,
} as unknown as CandidateEvent;

const conflict: FilingConflict = {
  byOccurrence: { o1: [event], o2: [event] },
  clock: 3,
};

const MOVE = "file the occurrence that opens it as a new event in that story";

describe("a freshness conflict", () => {
  it("offers to move a new story into the other reader's story", () => {
    const text = renderConflict(
      spec,
      result([
        { key: "o1", decision: "new_story", story_title: "Saudi escalation" },
        { key: "o2", decision: "new_story", with: "o1" },
      ] as ReaderResult["file"]["occurrences"]),
      conflict
    );
    expect(text).toContain('filed as opening the new story "Saudi escalation"');
    expect(text).toContain(MOVE);
  });

  it("says nothing of stories when every occurrence files into a ledger story", () => {
    const text = renderConflict(
      spec,
      result([
        { key: "o1", decision: "new_event", story: "st_b" },
        { key: "o2", decision: "new_event", story: "st_b" },
      ] as ReaderResult["file"]["occurrences"]),
      conflict
    );
    expect(text).not.toContain(MOVE);
    expect(text).toContain("Otherwise keep your filing.");
  });
});
