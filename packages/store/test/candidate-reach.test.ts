import type { Wikidata } from "@world-ledger/agents/wikidata/search";
import { localD1 } from "@world-ledger/db/local";
import type { LocalD1 } from "@world-ledger/db/local";
import { sql } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { fileDocument } from "../src/filing/file";
import type { FilingReceipt } from "../src/filing/types";
import { readerPorts } from "../src/ports";
import {
  filingOf,
  loadFixture,
  readerDocument,
  receiptOf,
  seedDocument,
} from "./helpers";
import type { Fixture } from "./helpers";

// Two ways the seeded trial ledger came to hold duplicates (FINDINGS.md §4). An event known only to
// its month starts on the month's first day, and a later report that gives the day two weeks in
// was not offered it. An entity spelled another way shares only some words of its name, and the
// search for every word offered nothing.

const DAY_MS = 86_400_000;
const TWO_WEEKS = 14;
const nobody: Wikidata = { search: () => Promise.resolve([]) };

let local: LocalD1;
let base: Fixture;
let first: FilingReceipt;
let monthStart = 0;

beforeAll(async () => {
  local = await localD1();
  base = loadFixture("anadolu-haiku");
  await seedDocument(local, base);
  first = receiptOf(await fileDocument(local.db, filingOf(base)));
  const id = first.ids["o1"] ?? "";
  const row = await local.db.get<{ start: number }>(
    sql`select time_start as start from event where id = ${id}`
  );
  const at = new Date(row?.start ?? 0);
  monthStart = Date.UTC(at.getUTCFullYear(), at.getUTCMonth(), 1);
  await local.db.run(
    sql`update event set time_start = ${monthStart}, time_precision = 'month' where id = ${id}`
  );
});

afterAll(async () => {
  await local.dispose();
});

describe("candidates across precisions", () => {
  it("offers a month-dated event to a report of a day two weeks into that month", async () => {
    const read = structuredClone(base.result.read);
    for (const e of read.entities) {
      e.ref = first.ids[e.key] ?? null;
    }
    const o1 = read.occurrences.find((o) => o.key === "o1");
    if (!o1) {
      throw new Error("the fixture has no o1");
    }
    o1.time = { start: monthStart + TWO_WEEKS * DAY_MS, precision: "day" };
    const found = await readerPorts(local.db, nobody).candidates(
      read,
      readerDocument(base)
    );
    expect((found.events["o1"] ?? []).map((e) => e.id)).toContain(
      first.ids["o1"]
    );
  });
});

describe("ledger matches across spellings", () => {
  it("offers an entity of the same type that shares only some words of the name", async () => {
    const read = structuredClone(base.result.read);
    const known = read.entities.find((e) => e.name === "Benjamin Netanyahu");
    if (!known) {
      throw new Error("the fixture has no Benjamin Netanyahu");
    }
    const variant = {
      ...known,
      key: "e99",
      ref: null,
      name: "Binyamin Netanyahu",
      surface: "Binyamin Netanyahu",
    };
    read.entities = [variant];
    read.occurrences = [];
    read.claims = [];
    read.relations = [];
    read.claim_links = [];
    const found = await readerPorts(local.db, nobody).candidates(
      read,
      readerDocument(base)
    );
    const offered = found.newEntities["e99"]?.ledger.map((e) => e.id) ?? [];
    expect(offered).toContain(first.ids[known.key]);
  });
});
