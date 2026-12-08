import type { WikidataHit } from "@world-ledger/agents/reader/ports";
import type { Wikidata } from "@world-ledger/agents/wikidata/search";
import { localD1 } from "@world-ledger/db/local";
import type { LocalD1 } from "@world-ledger/db/local";
import { sql } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { fileDocument } from "../src/filing/file";
import type { FilingReceipt } from "../src/filing/types";
import { readerPorts } from "../src/ports";
import {
  asDocument,
  attaching,
  filingOf,
  loadFixture,
  readerDocument,
  receiptOf,
  seedDocument,
} from "./helpers";
import type { Fixture } from "./helpers";

// A small ledger: the Anadolu report, a wire's report of the same happenings, and a third report
// whose endorsement event names only Trump.

const TRUMP: WikidataHit = {
  qid: "Q22686",
  label: "Donald Trump",
  description: "president of the United States",
};

const wikidata: Wikidata & { asked: string[] } = {
  asked: [],
  search(query) {
    this.asked.push(query);
    return Promise.resolve(query.includes("Trump") ? [TRUMP] : []);
  },
};

let local: LocalD1;
let base: Fixture;
let first: FilingReceipt;
let wire: FilingReceipt;
let narrow: FilingReceipt;

const fileFixture = async (fixture: Fixture): Promise<FilingReceipt> => {
  await seedDocument(local, fixture);
  return receiptOf(await fileDocument(local.db, filingOf(fixture)));
};

beforeAll(async () => {
  local = await localD1();
  base = loadFixture("anadolu-haiku");
  first = await fileFixture(base);
  const second = attaching(base, first, "wire-report");
  second.doc.source = {
    ...second.doc.source,
    id: "wire",
    name: "A Wire",
    kind: "wire",
    originGroup: "wire",
  };
  wire = await fileFixture(second);
  const third = asDocument(base, "trump-only");
  third.result.clock = wire.seq;
  const o1 = third.result.read.occurrences.find((o) => o.key === "o1");
  if (o1) {
    o1.participants = [{ entity: "e1", role: "actor" }];
  }
  narrow = await fileFixture(third);
});

afterAll(async () => {
  await local.dispose();
});

/** The fixture's read as the roster would have given it: every entity already known. */
const rostered = () => {
  const read = structuredClone(base.result.read);
  for (const e of read.entities) {
    e.ref = first.ids[e.key] ?? null;
  }
  return read;
};

describe("candidates", () => {
  it("ranks events by shared entities, then time, with stories, claims and relations", async () => {
    const ports = readerPorts(local.db, wikidata);
    const found = await ports.candidates(rostered(), readerDocument(base));
    expect(found.clock).toBe(narrow.seq);

    const events = found.events["o1"] ?? [];
    expect(events.length).toBeLessThanOrEqual(5);
    const ids = events.map((e) => e.id);
    expect(ids[0]).toBe(first.ids["o1"]);
    expect(ids).toContain(narrow.ids["o1"]);
    expect(ids.indexOf(narrow.ids["o1"] ?? "")).toBeGreaterThan(0);

    const [top] = events;
    expect(top?.why).toContain("Donald Trump");
    expect(top?.why).toContain("Benjamin Netanyahu");
    expect(top?.why).toContain("same day");
    const claimsOfO1 = base.result.read.claims.filter(
      (c) => c.occurrence === "o1"
    ).length;
    expect(top?.claims.length).toBe(Math.min(8, claimsOfO1));
    expect((top?.claims.length ?? 0) + (top?.moreClaims ?? 0)).toBe(claimsOfO1);
    expect(top?.claims[0]?.asserters).toContain("(2 outlets)");
    expect(top?.storyId).toBe(first.touched.story?.[0]);

    expect(found.stories.map((s) => s.id)).toContain(top?.storyId);
    const story = found.stories.find((s) => s.id === top?.storyId);
    expect(story?.events).toBe(2);

    expect(found.relations).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          id: first.ids["r0"],
          subject: "Benjamin Netanyahu",
          type: "leads",
          object: "Israel",
        }),
      ])
    );
    expect(found.newEntities).toEqual({});
  });

  it("matches unrostered entities in the ledger, and asks Wikidata only about unsettled ones", async () => {
    const read = rostered();
    for (const e of read.entities.filter((x) =>
      ["e1", "e2", "e7"].includes(x.key)
    )) {
      e.ref = null;
    }
    // A namesake of another type: not an exact match for the organization the ledger holds.
    const agency = read.entities.find((e) => e.key === "e7");
    if (agency) {
      agency.type = "person";
    }
    wikidata.asked.length = 0;
    const ports = readerPorts(local.db, wikidata);
    const found = await ports.candidates(read, readerDocument(base));

    // Trump's one exact match holds a QID: Wikidata is not asked.
    const trump = found.newEntities["e1"];
    expect(trump?.ledger.map((m) => m.id)).toContain(first.ids["e1"]);
    expect(trump?.ledger[0]?.matched.length).toBeGreaterThan(0);
    expect(trump?.wikidata).toEqual([]);
    // Netanyahu's match has no QID, and the agency's has another type: both are asked about.
    expect(found.newEntities["e2"]?.ledger.map((m) => m.id)).toContain(
      first.ids["e2"]
    );
    expect(wikidata.asked).toEqual(
      expect.arrayContaining(["Benjamin Netanyahu", "Anadolu Agency"])
    );
    expect(wikidata.asked).not.toContain("Donald Trump");

    // With no ledger match, Wikidata answers.
    const fresh = rostered();
    const stranger = fresh.entities.find((e) => e.key === "e1");
    if (stranger) {
      stranger.ref = null;
      stranger.name = "Donald Trump Junior";
      stranger.surface = "Donald Trump Junior";
    }
    const unknown = await ports.candidates(fresh, readerDocument(base));
    expect(unknown.newEntities["e1"]?.wikidata).toEqual([TRUMP]);
  });
});

describe("search_ledger", () => {
  it("groups what matches every word by kind, and reports what it showed", async () => {
    const ports = readerPorts(local.db, wikidata);
    const answer = await ports.searchLedger("Netanyahu");
    expect(answer.text).toContain("Entities:");
    expect(answer.text).toContain("Events:");
    expect(answer.ids).toContain(first.ids["e2"]);
    expect(answer.ids).toContain(first.ids["o1"]);
    const o1 = answer.events?.find((e) => e.id === first.ids["o1"]);
    expect(o1).toMatchObject({ precision: "day", claims: null });
    for (const id of answer.events?.map((e) => e.id) ?? []) {
      expect(answer.ids).toContain(id);
    }
  });

  it("falls back to any word, and says when nothing matches", async () => {
    const ports = readerPorts(local.db, wikidata);
    const loose = await ports.searchLedger("Netanyahu zebracorn");
    expect(loose.text).toMatch(/^Nothing has every word/u);
    expect(loose.ids).toContain(first.ids["e2"]);
    const none = await ports.searchLedger("zebracorn");
    expect(none).toEqual({
      text: 'Nothing in the ledger matches "zebracorn".',
      ids: [],
    });
  });
});

describe("read_record", () => {
  it("reads an event with every claim and participant", async () => {
    const ports = readerPorts(local.db, wikidata);
    const id = first.ids["o1"] ?? "";
    const answer = await ports.readRecord(id);
    const claims = base.result.read.claims
      .filter((c) => c.occurrence === "o1")
      .map((c) => first.ids[c.key]);
    expect(answer.text).toContain(`Claims (${claims.length}):`);
    expect(answer.text).toContain("Donald Trump");
    expect(answer.events).toEqual([
      expect.objectContaining({
        id,
        claims: expect.arrayContaining(claims),
      }),
    ]);
    expect(answer.events?.[0]?.claims).toHaveLength(claims.length);
    expect(answer.ids).toEqual(expect.arrayContaining([id, ...claims]));
  });

  it("reads a story with its events, and an entity with its aliases and events", async () => {
    const ports = readerPorts(local.db, wikidata);
    const storyId = first.touched.story?.[0] ?? "";
    const story = await ports.readRecord(storyId);
    expect(story.ids).toEqual(
      expect.arrayContaining([storyId, first.ids["o1"], first.ids["o2"]])
    );
    expect(story.events?.every((e) => e.claims === null)).toBe(true);

    const entity = await ports.readRecord(first.ids["e2"] ?? "");
    expect(entity.text).toContain("Benjamin Netanyahu [person]");
    expect(entity.text).toContain("Also known as: Israeli Prime Minister");
    expect(entity.ids).toContain(first.ids["o1"]);
  });

  it("follows a merge, and declines other kinds of ID", async () => {
    const ports = readerPorts(local.db, wikidata);
    const merged = narrow.ids["o6"] ?? "";
    const into = first.ids["o6"] ?? "";
    await local.db.run(
      sql`update event set merged_into = ${into} where id = ${merged}`
    );
    const answer = await ports.readRecord(merged);
    expect(answer.text).toMatch(
      new RegExp(`^${merged} was merged into ${into}`, "u")
    );
    expect(answer.ids).toContain(into);
    const claim = await ports.readRecord(first.ids["c1"] ?? "");
    expect(claim.ids).toEqual([]);
  });
});

describe("roster", () => {
  it("finds known entities named in a document", async () => {
    const ports = readerPorts(local.db, wikidata);
    const found = await ports.roster(
      readerDocument(
        base,
        "Benjamin Netanyahu met Donald Trump in Washington on Monday."
      )
    );
    expect(found.map((e) => e.id)).toEqual(
      expect.arrayContaining([first.ids["e1"], first.ids["e2"]])
    );
  });
});
