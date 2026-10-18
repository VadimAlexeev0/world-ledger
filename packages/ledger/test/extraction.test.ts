import { describe, expect, it } from "vitest";

import { foldParts } from "../src/extraction";
import type { RawExtraction } from "../src/extraction";

const occurrence = (
  key: string,
  partOf: string | null,
  background = false,
  timeStart = "2026-10-17"
): RawExtraction["occurrences"][number] => ({
  key,
  type: "protest.riot",
  summary: key,
  place: null,
  country: "FR",
  time_start: timeStart,
  time_end: null,
  time_precision: "day",
  background,
  part_of: partOf,
  participants: [{ mention: `m-${key}`, role: "actor" }],
});

const claim = (key: string, on: string): RawExtraction["claims"][number] => ({
  key,
  occurrence: on,
  proposition: key,
  modality: "fact",
  high_impact: null,
  durable: false,
  assertions: [],
});

const extraction = (
  occurrences: RawExtraction["occurrences"],
  claims: RawExtraction["claims"]
): RawExtraction => ({ mentions: [], occurrences, claims });

describe("foldParts", () => {
  it("folds parts and reactions into the happening, through chains", () => {
    const folded = foldParts(
      extraction(
        [
          occurrence("o1", null),
          occurrence("o2", "o1"),
          occurrence("o3", "o2"),
        ],
        [claim("c1", "o1"), claim("c2", "o2"), claim("c3", "o3")]
      )
    );
    expect(folded.occurrences.map((o) => o.key)).toEqual(["o1"]);
    expect(folded.claims.map((c) => c.occurrence)).toEqual(["o1", "o1", "o1"]);
    expect(folded.occurrences[0]?.participants).toHaveLength(3);
  });

  it("never folds news into background or background into news", () => {
    const folded = foldParts(
      extraction(
        [
          occurrence("news", "outbreak"),
          occurrence("outbreak", null, true),
          occurrence("earlier", "news", true),
        ],
        [claim("c1", "news"), claim("c2", "earlier")]
      )
    );
    expect(folded.occurrences.map((o) => o.key)).toEqual([
      "news",
      "outbreak",
      "earlier",
    ]);
  });

  it("leaves a cycle unfolded", () => {
    const folded = foldParts(
      extraction(
        [occurrence("a", "b"), occurrence("b", "a")],
        [claim("c1", "a"), claim("c2", "b")]
      )
    );
    expect(folded.occurrences.map((o) => o.key).toSorted()).toEqual(["a", "b"]);
    expect(folded.claims.map((c) => c.occurrence)).toEqual(["a", "b"]);
  });

  it("keeps each claim's own time when its happening folds into another", () => {
    const folded = foldParts(
      extraction(
        [
          occurrence("campaign", null, false, "2026-10-16"),
          occurrence("strike", "campaign", false, "2026-10-18"),
        ],
        [claim("c1", "campaign"), claim("c2", "strike")]
      )
    );
    expect(folded.claims.map((c) => [c.occurrence, c.time_start])).toEqual([
      ["campaign", "2026-10-16"],
      ["campaign", "2026-10-18"],
    ]);
  });
});
