import { describe, expect, it } from "vitest";

import type { ResolvedRead } from "../src/contracts/check-read";
import type { FileSubmission } from "../src/contracts/reader";
import { tidyFile } from "../src/contracts/tidy-file";

// In the seeded trial ledger, nine self-check turns were spent on "o3.with: o1 must open a new story
// itself" after o1 switched to attach (FINDINGS.md §3). The join is rewritten to the story o1 is in.

const read = {
  entities: [],
  occurrences: [{ key: "o1" }, { key: "o2" }, { key: "o3" }],
  claims: [],
  relations: [],
  merged: {},
} as unknown as ResolvedRead;

const filing = (occurrences: FileSubmission["occurrences"]): FileSubmission =>
  ({
    entities: [],
    occurrences,
    claims: [],
    relations: [],
    updates: [],
    markers: [],
  }) as unknown as FileSubmission;

const storyOfEvent = new Map([["evt_a", "sto_a"]]);

describe("rejoining a story that moved", () => {
  it("files a join beside an attached occurrence as a new event in its story", () => {
    const { file, notes } = tidyFile(
      filing([
        { key: "o1", decision: "attach", event: "evt_a" },
        { key: "o2", decision: "new_story", with: "o1" },
      ] as FileSubmission["occurrences"]),
      read,
      storyOfEvent
    );
    expect(file.occurrences[1]).toEqual({
      key: "o2",
      decision: "new_event",
      story: "sto_a",
    });
    expect(notes.join(" ")).toContain("o2 is now a new event in sto_a");
  });

  it("follows an occurrence that opened an event in a ledger story", () => {
    const { file } = tidyFile(
      filing([
        { key: "o1", decision: "new_event", story: "sto_b" },
        { key: "o3", decision: "new_story", with: "o1" },
      ] as FileSubmission["occurrences"]),
      read,
      storyOfEvent
    );
    expect(file.occurrences[1]).toEqual({
      key: "o3",
      decision: "new_event",
      story: "sto_b",
    });
  });

  it("leaves a join to a new story alone", () => {
    const occurrences = [
      { key: "o1", decision: "new_story" },
      { key: "o2", decision: "new_story", with: "o1" },
    ] as FileSubmission["occurrences"];
    const { file, notes } = tidyFile(filing(occurrences), read, storyOfEvent);
    expect(file.occurrences).toEqual(occurrences);
    expect(notes).toEqual([]);
  });
});

// The dry runs opened stories such as "Russia invades Ukraine in 2022" for a document's background.
const withBackground = {
  ...read,
  occurrences: [{ key: "o1" }, { key: "o2", background: true }, { key: "o3" }],
} as unknown as ResolvedRead;

describe("background filed as a story of its own", () => {
  it("goes into the ledger story the document's news is filed in", () => {
    const { file, notes } = tidyFile(
      filing([
        { key: "o1", decision: "attach", event: "evt_a" },
        { key: "o2", decision: "new_story", story_title: "The war" },
      ] as FileSubmission["occurrences"]),
      withBackground,
      storyOfEvent
    );
    expect(file.occurrences[1]).toEqual({
      key: "o2",
      decision: "new_event",
      story: "sto_a",
    });
    expect(notes.join(" ")).toContain("o2 is background");
  });

  it("joins the new story the document's news opens", () => {
    const { file } = tidyFile(
      filing([
        { key: "o1", decision: "new_story", story_title: "The strike" },
        { key: "o2", decision: "new_story", story_title: "The war" },
      ] as FileSubmission["occurrences"]),
      withBackground,
      storyOfEvent
    );
    expect(file.occurrences[1]).toEqual({
      key: "o2",
      decision: "new_story",
      with: "o1",
    });
  });

  it("leaves a roundup's background as filed", () => {
    const occurrences = [
      { key: "o1", decision: "new_event", story: "sto_a" },
      { key: "o2", decision: "new_story", story_title: "The war" },
      { key: "o3", decision: "new_event", story: "sto_b" },
    ] as FileSubmission["occurrences"];
    const { file } = tidyFile(
      filing(occurrences),
      withBackground,
      storyOfEvent
    );
    expect(file.occurrences).toEqual(occurrences);
  });
});
