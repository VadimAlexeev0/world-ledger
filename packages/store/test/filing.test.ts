import { localD1 } from "@world-ledger/db/local";
import type { LocalD1 } from "@world-ledger/db/local";
import { identityKey } from "@world-ledger/domain/keys";
import { SPLITTER_VERSION } from "@world-ledger/domain/sentences";
import { sql } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { fileDocument } from "../src/filing/file";
import { filedName } from "../src/filing/types";
import {
  asDocument,
  attaching,
  countRows,
  filingOf,
  fixtureNames,
  loadFixture,
  receiptOf,
  seedDocument,
} from "./helpers";
import type { Counts, Fixture } from "./helpers";

let local: LocalD1;

beforeEach(async () => {
  local = await localD1();
});

afterEach(async () => {
  await local.dispose();
});

const file = async (fixture: Fixture, acknowledgedClock?: number) => {
  await seedDocument(local, fixture);
  return fileDocument(
    local.db,
    filingOf(fixture),
    acknowledgedClock === undefined ? {} : { acknowledgedClock }
  );
};

interface AssertionRow {
  claimId: string;
  start: number;
  end: number;
  text: string;
  quoted: number;
  sentences: string;
  splitter: string;
  relayChain: string;
}

type Ids = Record<string, string>;

/** Every key maps, merged occurrences to their root's event. */
const expectKeysMapped = ({ result: { read } }: Fixture, ids: Ids) => {
  for (const key of [
    ...read.entities.map((e) => e.key),
    ...read.occurrences.map((o) => o.key),
    ...Object.keys(read.merged),
    ...read.claims.map((c) => c.key),
  ]) {
    expect(ids[key], key).toBeTruthy();
  }
  for (const [merged, root] of Object.entries(read.merged)) {
    expect(ids[merged]).toBe(ids[root]);
  }
};

/** Mentions meet on one entity only when they share a QID, or a name and type. */
const expectEntitiesMet = (
  { result: { read, file: f } }: Fixture,
  ids: Ids
) => {
  const qidOf = new Map(
    f.entities.flatMap((d) =>
      d.decision === "new" ? [[d.key, d.qid] as const] : []
    )
  );
  const keyOf = (e: (typeof read.entities)[number]) =>
    `${e.type} ${identityKey(filedName(e.name))}`;
  for (const a of read.entities) {
    const together = read.entities.filter(
      (b) => a.key < b.key && ids[a.key] === ids[b.key]
    );
    for (const b of together) {
      const sameQid =
        Boolean(qidOf.get(a.key)) && qidOf.get(a.key) === qidOf.get(b.key);
      expect(sameQid || keyOf(a) === keyOf(b), `${a.key} and ${b.key}`).toBe(
        true
      );
    }
  }
};

const expectCounts = (fixture: Fixture, ids: Ids, counts: Counts) => {
  const { read, file: f } = fixture.result;
  expect(counts.entity).toBe(
    new Set(read.entities.map((e) => ids[e.key])).size
  );
  expect(counts.story).toBe(
    f.occurrences.filter((d) => d.decision === "new_story" && !d.with).length
  );
  expect(counts.event).toBe(read.occurrences.length);
  expect(counts.claim).toBe(read.claims.length);
  expect(counts.assertion).toBe(
    new Set(
      read.claims.flatMap((c) =>
        c.assertions.map((a) => `${c.key} ${a.span.start}`)
      )
    ).size
  );
  const triples = read.relations.flatMap((r) => {
    const [s, o] = [ids[r.subject], ids[r.object]];
    return s === o ? [] : [`${s} ${r.type} ${o}`];
  });
  expect(counts.relation).toBe(new Set(triples).size);
  const backing = read.relations.flatMap((r, i) => {
    const relation = ids[`r${i}`];
    return relation ? [`${relation} ${ids[r.claim]}`] : [];
  });
  expect(counts.relation_claim).toBe(new Set(backing).size);
  expect(counts.feed_entry).toBe(f.updates.length);
  expect(counts.marker).toBe(f.markers.length);
  expect(counts.change).toBe(1);
  expect(counts.search).toBeGreaterThanOrEqual(
    counts.entity + counts.story + counts.event + counts.claim
  );
};

/** Assertions carry the verbatim span, its offsets, the splitter it was cut by, and the relays. */
const expectAssertions = async ({ result: { read } }: Fixture, ids: Ids) => {
  const rows = await local.db.all<AssertionRow>(sql`
    select claim_id as claimId, start, end, text, quoted, sentences, splitter,
      relay_chain as relayChain
    from assertion`);
  for (const c of read.claims) {
    for (const a of c.assertions) {
      const row = rows.find(
        (r) => r.claimId === ids[c.key] && r.start === a.span.start
      );
      expect(row, `${c.key} at ${a.span.start}`).toMatchObject({
        end: a.span.end,
        text: a.span.text,
        quoted: a.span.quoted ? 1 : 0,
        sentences: JSON.stringify(a.span.sentences),
        splitter: SPLITTER_VERSION,
      });
      const relays = JSON.parse(row?.relayChain ?? "[]") as { label: string }[];
      expect(relays.map((l) => l.label)).toEqual(a.via);
    }
  }
};

describe("filing into an empty ledger", () => {
  it.each(fixtureNames)(
    "files %s with a row for everything it records",
    async (name) => {
      const fixture = loadFixture(name);
      const receipt = receiptOf(await file(fixture));
      expectKeysMapped(fixture, receipt.ids);
      expectEntitiesMet(fixture, receipt.ids);
      expectCounts(fixture, receipt.ids, await countRows(local));
      await expectAssertions(fixture, receipt.ids);
      const doc = await local.db.get<{ status: string }>(
        sql`select status from document where id = ${fixture.doc.id}`
      );
      expect(doc?.status).toBe("processed");
      expect(receipt.touched.event).toHaveLength(
        fixture.result.read.occurrences.length
      );
      expect(receipt.touched.document).toEqual([fixture.doc.id]);
      expect(Object.keys(receipt.impact).toSorted()).toEqual(
        [...(receipt.touched.story ?? [])].toSorted()
      );
    }
  );

  it("feeds an update per material occurrence and marks its story", async () => {
    const fixture = loadFixture("mada-masr-muse");
    const { ids } = receiptOf(await file(fixture));
    const feed = await local.db.all<{
      kind: string;
      eventId: string;
      claimIds: string;
      material: number | null;
    }>(sql`
      select f.kind, f.event_id as eventId, f.claim_ids as claimIds,
        s.last_material_at as material
      from feed_entry f join story s on s.id = f.story_id`);
    expect(feed.map((f) => f.eventId).toSorted()).toEqual(
      fixture.result.file.updates.map((u) => ids[u.occurrence]).toSorted()
    );
    expect(feed.every((f) => f.kind === "new" && f.material !== null)).toBe(
      true
    );
    const markers = await local.db.all<{
      subjectKind: string;
      subjectId: string;
    }>(
      sql`select subject_kind as subjectKind, subject_id as subjectId from marker`
    );
    expect(markers).toEqual(
      expect.arrayContaining(
        fixture.result.file.markers.map((m) => ({
          subjectKind: "entity",
          subjectId: ids[m.subject],
        }))
      )
    );
  });
});

describe("filing again", () => {
  it("returns the first receipt for the same document, writing nothing", async () => {
    const fixture = loadFixture("anadolu-haiku");
    const first = receiptOf(await file(fixture));
    const before = await countRows(local);
    const again = receiptOf(await fileDocument(local.db, filingOf(fixture)));
    expect(again).toMatchObject({
      seq: first.seq,
      ids: first.ids,
      touched: first.touched,
      impact: first.impact,
      replayed: true,
    });
    expect(first.replayed).toBe(false);
    expect(await countRows(local)).toEqual(before);
  });
});

describe("a second document about the same happenings", () => {
  it("adds its assertions to the existing claims instead of new claims", async () => {
    const base = loadFixture("anadolu-haiku");
    const first = receiptOf(await file(base));
    const before = await countRows(local);
    const second = receiptOf(
      await file(attaching(base, first, "second-report"))
    );
    const after = await countRows(local);
    expect(second.seq).toBeGreaterThan(first.seq);
    for (const table of [
      "entity",
      "story",
      "event",
      "claim",
      "relation",
      "relation_claim",
    ] as const) {
      expect(after[table], table).toBe(before[table]);
    }
    expect(after.assertion).toBe(before.assertion * 2);
    for (const key of Object.keys(first.ids)) {
      expect(second.ids[key], key).toBe(first.ids[key]);
    }
    const perClaim = await local.db.all<{ n: number }>(sql`
      select count(distinct document_id) as n from assertion group by claim_id`);
    expect(perClaim.every((row) => row.n === 2)).toBe(true);
  });

  // architecture.md §4 (owner, 9 Dec): the outlet is the asserter of its own voice. Since go-live
  // 2,489 of 4,214 such assertions had no entity, though the ledger held the outlet's.
  it("files an assertion in the outlet's own name under the outlet's entity", async () => {
    const base = loadFixture("anadolu-haiku");
    const first = receiptOf(await file(base));
    const next = attaching(base, first, "outlet-voice");
    for (const c of next.result.read.claims) {
      for (const a of c.assertions) {
        if (a.actor_label === "Anadolu Agency") {
          a.actor = null;
        }
      }
    }
    receiptOf(await file(next));
    const rows = await local.db.all<{ actor: string | null }>(sql`
      select actor_entity_id as actor from assertion
      where document_id = ${next.doc.id} and actor_label = 'Anadolu Agency'`);
    expect(rows.length).toBeGreaterThan(0);
    expect(rows.every((r) => r.actor === first.ids["e7"])).toBe(true);
  });

  it("is refused when a claim it calls the same belongs to another event", async () => {
    const base = loadFixture("anadolu-haiku");
    const first = receiptOf(await file(base));
    const next = attaching(base, first, "misfiled");
    const [c1] = next.result.file.claims;
    const elsewhere = base.result.read.claims.find(
      (c) => first.ids[c.occurrence] !== first.ids["o1"]
    );
    if (c1?.decision === "same_as" && elsewhere) {
      c1.claim = first.ids[elsewhere.key] ?? "";
    }
    await seedDocument(local, next);
    const outcome = await fileDocument(local.db, filingOf(next));
    expect(outcome).toMatchObject({
      invalid: [expect.stringContaining("c1:")],
    });
  });
});

describe("entities at write time", () => {
  it("reuses an entity by QID, or by name and type, and learns a QID it lacked", async () => {
    const base = loadFixture("anadolu-haiku");
    const first = receiptOf(await file(base));
    const next = asDocument(base, "later-report");
    next.result.clock = first.seq;
    const { read, file: decisions } = next.result;
    // A different wording of an entity filed with a QID, and a QID for one filed without.
    const trump = read.entities.find((e) => e.key === "e1");
    if (trump) {
      trump.name = "President Donald J. Trump";
    }
    const netanyahu = decisions.entities.find((d) => d.key === "e2");
    if (netanyahu?.decision === "new") {
      netanyahu.qid = "Q43723";
    }
    const before = await countRows(local);
    const second = receiptOf(await file(next));
    expect(second.ids["e1"]).toBe(first.ids["e1"]);
    expect(second.ids["e2"]).toBe(first.ids["e2"]);
    expect(second.ids["e4"]).toBe(first.ids["e4"]);
    const after = await countRows(local);
    expect(after.entity).toBe(before.entity);
    const learned = await local.db.get<{ qid: string | null }>(
      sql`select qid from entity where id = ${first.ids["e2"] ?? ""}`
    );
    expect(learned?.qid).toBe("Q43723");
    const alias = await local.db.get<{ entityId: string }>(sql`
      select entity_id as entityId from entity_alias
      where alias_key = ${identityKey("President Donald J. Trump")}`);
    expect(alias?.entityId).toBe(first.ids["e1"]);
  });

  // A key drops "party", so India's "Congress Party" and the US "Congress" share one (9 Dec 2026).
  it("files a name two entities share a key for under the one carrying that very name", async () => {
    const base = loadFixture("anadolu-haiku");
    const first = receiptOf(await file(base));
    await local.db.run(sql`insert into entity (id, type, name, name_key)
      values ('ent_a_us_congress', 'organization', 'United States Congress', ${identityKey("United States Congress")}),
        ('ent_b_inc', 'organization', 'Indian National Congress', ${identityKey("Indian National Congress")})`);
    await local.db
      .run(sql`insert into entity_alias (alias_key, entity_id, alias)
      values (${identityKey("Congress")}, 'ent_a_us_congress', 'Congress'),
        (${identityKey("Congress Party")}, 'ent_b_inc', 'Congress Party')`);
    const next = asDocument(base, "indian-express");
    next.result.clock = first.seq;
    const court = next.result.read.entities.find((e) => e.key === "e10");
    if (court) {
      court.name = "Congress party";
    }
    const second = receiptOf(await file(next));
    expect(second.ids["e10"]).toBe("ent_b_inc");
  });

  it("keeps entities apart when their QIDs differ", async () => {
    const base = loadFixture("anadolu-haiku");
    const first = receiptOf(await file(base));
    const next = asDocument(base, "namesake");
    next.result.clock = first.seq;
    const trump = next.result.file.entities.find((d) => d.key === "e1");
    if (trump?.decision === "new") {
      trump.qid = "Q999999999";
    }
    const second = receiptOf(await file(next));
    expect(second.ids["e1"]).not.toBe(first.ids["e1"]);
  });
});

describe("places", () => {
  it("files a party's own name for a place under the recognised place, keeping it as an alias", async () => {
    const fixture = loadFixture("anadolu-haiku");
    const place = fixture.result.read.entities.find((e) => e.key === "e8");
    const decision = fixture.result.file.entities.find((d) => d.key === "e8");
    if (!place || decision?.decision !== "new") {
      throw new Error("The fixture's place e8 is gone");
    }
    place.name = "Judea and Samaria";
    decision.qid = "Q513200";
    const receipt = receiptOf(await file(fixture));
    const id = receipt.ids["e8"] ?? "";
    const row = await local.db.get<{ name: string; qid: string | null }>(
      sql`select name, qid from entity where id = ${id}`
    );
    expect(row).toEqual({ name: "West Bank", qid: "Q36678" });
    const alias = await local.db.get<{ entityId: string }>(sql`
      select entity_id as entityId from entity_alias
      where alias_key = ${identityKey("Judea and Samaria")}`);
    expect(alias?.entityId).toBe(id);
    const labels = await local.db.all<{ placeLabel: string }>(sql`
      select place_label as placeLabel from event where place_entity_id = ${id}`);
    expect(labels.map((l) => l.placeLabel)).toEqual(["West Bank"]);
  });
});

describe("freshness", () => {
  it("returns events filed after the session read the ledger, and files once they are acknowledged", async () => {
    const base = loadFixture("anadolu-haiku");
    const rival = asDocument(base, "read-side-by-side");
    // The rival read the ledger at clock 0, before the first report was filed.
    const first = receiptOf(await file(base));
    const before = await countRows(local);
    const outcome = await file(rival);
    if (!("conflict" in outcome)) {
      throw new Error(`expected a conflict, got ${JSON.stringify(outcome)}`);
    }
    const { byOccurrence, clock } = outcome.conflict;
    expect(clock).toBe(first.seq);
    expect(byOccurrence["o1"]?.map((e) => e.id)).toContain(first.ids["o1"]);
    const shown = byOccurrence["o1"]?.find((e) => e.id === first.ids["o1"]);
    expect(shown?.why).toContain("filed while you worked");
    expect(shown?.claims.length).toBeGreaterThan(0);
    expect(await countRows(local)).toEqual(before);

    const filed = receiptOf(
      await fileDocument(local.db, filingOf(rival), {
        acknowledgedClock: clock,
      })
    );
    expect(filed.seq).toBeGreaterThan(first.seq);
  });

  it("counts only events created after the clock, not ones that gained a report", async () => {
    const base = loadFixture("anadolu-haiku");
    const first = receiptOf(await file(base));
    const second = receiptOf(
      await file(attaching(base, first, "second-report"))
    );
    // Read before the second report: the events it reported on are older than the clock.
    const opened = asDocument(base, "opens-again");
    opened.result.clock = first.seq;
    const third = receiptOf(await file(opened));
    expect(third.seq).toBeGreaterThan(second.seq);

    // Read before the third: the events it opened are newer than the clock.
    const late = asDocument(base, "late-report");
    late.result.clock = second.seq;
    const outcome = await file(late);
    if (!("conflict" in outcome)) {
      throw new Error(`expected a conflict, got ${JSON.stringify(outcome)}`);
    }
    const shown = outcome.conflict.byOccurrence["o1"]?.map((e) => e.id);
    expect(shown).toContain(third.ids["o1"]);
    expect(shown).not.toContain(first.ids["o1"]);
  });
});

describe("a tie's dates", () => {
  it("files the start and end the reader gives a new tie", async () => {
    // architecture.md §6: a tie the document dates as over is filed with its end.
    const fixture = loadFixture("mada-masr-muse");
    const [first] = fixture.result.read.relations;
    if (!first) {
      throw new Error("expected the fixture to record a relation");
    }
    first.since = "2015";
    first.until = "2019-01";
    const { ids } = receiptOf(await file(fixture));
    const row = await local.db.get<{ validFrom: string; validTo: string }>(
      sql`select valid_from as validFrom, valid_to as validTo from relation where id = ${ids.r0}`
    );
    expect(row).toEqual({ validFrom: "2015", validTo: "2019-01" });
  });
});
