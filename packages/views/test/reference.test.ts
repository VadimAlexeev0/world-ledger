import { describe, expect, it } from "vitest";

import { blockViews } from "../src/assemble/blocks";
import { indexLedger } from "../src/assemble/ledger-index";
import { referenceEnds, withReferenceTies } from "../src/assemble/reference";
import { isPast, relationsOf } from "../src/assemble/relations";
import type { Block } from "../src/contract";
import { pastNote, relationSpan } from "../src/format";
import { emptyRecords } from "../src/records";
import type { EntityRecord, EventRecord, LedgerRecords } from "../src/records";

const entity = (
  id: string,
  type: string,
  qid: string,
  facts: EntityRecord["facts"] = []
): EntityRecord => ({
  id,
  name: id,
  type,
  qid,
  description: null,
  wikidataDescription: null,
  country: null,
  image: null,
  coords: null,
  facts,
});

const records = (over: Partial<LedgerRecords>): LedgerRecords => ({
  ...emptyRecords(Date.UTC(2026, 11, 8)),
  ...over,
});

describe("withReferenceTies", () => {
  const eisenkot = entity("eisenkot", "person", "Q1", [
    {
      property: "P241",
      values: [{ qid: "Q2", start: "1978", end: "2019-01-15" }],
    },
  ]);
  const idf = entity("idf", "organization", "Q2");

  it("draws a tie no claim states", () => {
    const relations = withReferenceTies(records({ entities: [eisenkot, idf] }));
    expect(relations).toEqual([
      {
        id: "ref~eisenkot~member_of~idf",
        subjectId: "eisenkot",
        type: "member_of",
        objectId: "idf",
        validFrom: "1978",
        validTo: "2019-01-15",
        proposedReason: null,
        reference: { basis: "wikidata", factId: "Q1/P241" },
      },
    ]);
  });

  it("gives a claimed tie its end from Wikidata, and draws it once", () => {
    const claimed = {
      id: "rel_1",
      subjectId: "eisenkot",
      type: "member_of",
      objectId: "idf",
      validFrom: "2008",
      validTo: null,
      proposedReason: null,
    };
    const relations = withReferenceTies(
      records({ entities: [eisenkot, idf], relations: [claimed] })
    );
    expect(relations).toEqual([
      { ...claimed, validTo: "2019-01-15", endedBy: "Q1/P241" },
    ]);
  });
});

describe("isPast", () => {
  const now = Date.UTC(2026, 11, 8);

  it("reads an ended tie, or one last stated years ago, as past", () => {
    expect(isPast("2019-01-15", null, now)).toBe(true);
    expect(isPast(null, "2008", now)).toBe(true);
  });

  it("keeps a tie current while it is recently stated or open", () => {
    expect(isPast(null, "2026-11", now)).toBe(false);
    expect(isPast(null, null, now)).toBe(false);
    expect(isPast("2027", "2008", now)).toBe(false);
  });
});

describe("relationSpan", () => {
  const tie = { validFrom: null, validTo: null, lastStated: null, past: false };

  it("gives a tie's span as its rows say it", () => {
    expect(relationSpan({ ...tie, validFrom: "2015", validTo: "2019" })).toBe(
      "2015 to 2019"
    );
    expect(relationSpan({ ...tie, validTo: "2019" })).toBe("until 2019");
    expect(relationSpan({ ...tie, validFrom: "2015" })).toBe("since 2015");
    expect(relationSpan({ ...tie, lastStated: "2008", past: true })).toBe(
      "last stated 2008"
    );
    expect(relationSpan(tie)).toBeNull();
  });
});

describe("referenceEnds", () => {
  it("reads a reference tie's two entities back from its ID", () => {
    expect(referenceEnds("ref~ent_a1~member_of~ent_b2")).toEqual({
      subjectId: "ent_a1",
      objectId: "ent_b2",
    });
    expect(referenceEnds("rel_0mxf1")).toBeNull();
  });
});

describe("pastNote", () => {
  it("says on a past tie's line when it ended or was last stated", () => {
    const tie = { validTo: null, lastStated: null, past: true };
    expect(pastNote({ ...tie, validTo: "2009-09" })).toBe("until Sept 2009");
    expect(pastNote({ ...tie, lastStated: "2008" })).toBe("last stated 2008");
    expect(pastNote({ ...tie, past: false, validTo: "2027" })).toBeNull();
  });
});

describe("relationsOf", () => {
  // design.md §7.3: a reference tie of where something is sits on the page of what is located.
  const israel = entity("israel", "state", "Q801");
  const likud = entity("likud", "organization", "Q2", [
    { property: "P159", values: [{ qid: "Q801", start: null, end: null }] },
  ]);
  const ix = indexLedger(records({ entities: [israel, likud] }), {
    stories: [],
    entities: [],
    topics: [],
  });

  it("keeps a reference tie of place on the located's page, not the place's", () => {
    expect(relationsOf(ix, "likud").map((r) => r.object.id)).toEqual([
      "israel",
    ]);
    expect(relationsOf(ix, "israel")).toEqual([]);
  });
});

describe("a story's timeline beside its coming up", () => {
  // design.md §6: an event still to come is left to "Coming up", so one date is not shown twice.
  const now = Date.UTC(2026, 11, 8);
  const event = (id: string, at: number, scheduled: boolean): EventRecord => ({
    id,
    storyId: "st",
    headline: id,
    type: "political",
    family: "politics",
    placeEntityId: null,
    place: null,
    country: null,
    timeStart: at,
    timePrecision: "day",
    impact: "high",
    scheduled,
    background: false,
    createdAt: now,
  });
  const ix = indexLedger(
    records({
      events: [
        event("formed", now - 86_400_000, false),
        event("vote", now + 6 * 86_400_000, true),
      ],
    }),
    { stories: [], entities: [], topics: [] }
  );
  const timeline: Block = {
    kind: "timeline",
    caption: "How it unfolded",
    eventIds: ["formed", "vote"],
  };
  const next: Block = {
    kind: "whats_next",
    caption: "Coming up",
    items: [
      { at: "2026-12-14", precision: "day", label: "Vote", cites: ["c1"] },
    ],
  };
  const entries = (blocks: Block[]) =>
    blockViews(ix, { id: "st", blocks }).flatMap((b) =>
      b.kind === "timeline" ? b.entries.map((e) => e.eventId) : []
    );

  it("leaves the vote to coming up", () => {
    expect(entries([timeline, next])).toEqual(["formed"]);
  });

  it("keeps it in a timeline with no coming up beside it", () => {
    expect(entries([timeline])).toEqual(["formed", "vote"]);
  });
});
