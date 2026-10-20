import type {
  FileSubmission,
  ReadSubmission,
} from "@world-ledger/ledger/contracts/reader";
import { describe, expect, it } from "vitest";

import { applyEdits } from "../src/reader/edits";

const read: ReadSubmission = {
  entities: [
    {
      key: "e1",
      ref: null,
      surface: "Kestria",
      name: "Kestria",
      type: "state",
    },
  ],
  occurrences: [
    {
      key: "o1",
      headline: "Kestria strikes depot",
      type: "conflict.drone",
      when: { date: "2026-10-19", precision: "day" },
      participants: [],
      scheduled: false,
      background: false,
      impact: "medium",
    },
  ],
  claims: [
    {
      key: "c1",
      occurrence: "o1",
      proposition: "Kestria struck a depot",
      modality: "fact",
      central: true,
      self_attested: false,
      assertions: [
        {
          actor: null,
          actor_label: "the outlet",
          via: [],
          stance: "asserts",
          cite: { sentences: [1] },
        },
      ],
    },
  ],
  claim_links: [],
  relations: [],
};
const file: FileSubmission = {
  entities: [],
  occurrences: [{ key: "o1", decision: "new_story", story_title: "Strikes" }],
  claims: [],
  relations: [],
  updates: [],
  markers: [],
};

describe("applyEdits", () => {
  it("sets a field deep in an item and reports what it touched", () => {
    const result = applyEdits({ read, file }, [
      {
        op: "set",
        key: "c1",
        path: "assertions[0].actor_label",
        value: "two officials",
      },
      { op: "set", key: "c1", path: "modality", value: "allegation" },
    ]);
    expect(result.ok).toBe(true);
    if (result.ok) {
      const [claim] = result.working.read.claims;
      expect(claim?.assertions[0]?.actor_label).toBe("two officials");
      expect(claim?.modality).toBe("allegation");
      expect(result.touched).toEqual(["c1", "c1"]);
    }
  });

  it("changes nothing when one edit of the call fails, and says which", () => {
    const result = applyEdits({ read, file }, [
      { op: "set", key: "c1", path: "modality", value: "allegation" },
      { op: "set", key: "c1", path: "modality", value: "rumour" },
      { op: "remove", key: "c9" },
    ]);
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.errors).toHaveLength(2);
      expect(result.errors[0]).toContain("edit 2 (set c1)");
      expect(result.errors[1]).toContain("c9 is not in your record");
    }
  });

  it("adds, removes and replaces filing decisions", () => {
    const result = applyEdits({ read, file }, [
      {
        op: "add",
        kind: "claim",
        value: {
          key: "c2",
          occurrence: "o1",
          proposition: "Two people were killed",
          modality: "fact",
          assertions: [
            {
              actor_label: "the outlet",
              stance: "asserts",
              cite: { sentences: [1] },
            },
          ],
        },
      },
      { op: "remove", key: "c1" },
      {
        op: "file",
        kind: "occurrence",
        value: {
          key: "o1",
          decision: "new_story",
          story_title: "Kestrian strikes",
        },
      },
    ]);
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.working.read.claims.map((c) => c.key)).toEqual(["c2"]);
      expect(result.working.file.occurrences).toEqual([
        { key: "o1", decision: "new_story", story_title: "Kestrian strikes" },
      ]);
    }
  });
});
