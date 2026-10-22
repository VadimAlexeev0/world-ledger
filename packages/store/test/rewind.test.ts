import { localD1 } from "@world-ledger/db/local";
import type { LocalD1 } from "@world-ledger/db/local";
import { sql } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { fileDocument } from "../src/filing/file";
import { rewindFiling } from "../src/playground/rewind";
import {
  asDocument,
  attaching,
  countRows,
  filingOf,
  loadFixture,
  receiptOf,
  seedDocument,
} from "./helpers";

// Rewinding a filing on a scratch ledger (LEARNING-PLAN.md §7), measured before use: the ledger
// is as it was before the filing, the same reader output files again to the same rows, and what
// a later filing rests on stays.

let local: LocalD1;

beforeEach(async () => {
  local = await localD1();
});

afterEach(async () => {
  await local.dispose();
});

const propositions = async () => {
  const rows = await local.db.all<{ p: string }>(
    sql`select proposition as p from claim order by proposition`
  );
  return rows.map((r) => r.p);
};

describe("rewinding a filing", () => {
  it("leaves the ledger as before it, and the same output files again the same", async () => {
    const fixture = loadFixture("anadolu-haiku");
    await seedDocument(local, fixture);
    const empty = await countRows(local);
    receiptOf(await fileDocument(local.db, filingOf(fixture)));
    const filed = await countRows(local);
    const said = await propositions();

    const report = await rewindFiling(local.db, fixture.doc.id);
    expect(report.rewound).toBe(true);
    expect(await countRows(local)).toEqual(empty);
    expect(
      await local.db.get(
        sql`select status from document where id = ${fixture.doc.id}`
      )
    ).toEqual({ status: "fetched" });

    const again = receiptOf(await fileDocument(local.db, filingOf(fixture)));
    expect(again.replayed).toBe(false);
    expect(await countRows(local)).toEqual(filed);
    expect(await propositions()).toEqual(said);
  });

  it("keeps what a later filing rests on", async () => {
    const base = loadFixture("anadolu-haiku");
    await seedDocument(local, base);
    const first = receiptOf(await fileDocument(local.db, filingOf(base)));
    const second = attaching(base, first, "doc_second");
    await seedDocument(local, asDocument(second, "doc_second"));
    receiptOf(await fileDocument(local.db, filingOf(second)));
    const both = await countRows(local);

    const report = await rewindFiling(local.db, base.doc.id);
    expect(report.claims).toBe(0);
    const after = await countRows(local);
    // Only the first document's assertions, its feed lines and its change row went.
    expect(after.claim).toBe(both.claim);
    expect(after.event).toBe(both.event);
    expect(after.entity).toBe(both.entity);
    expect(after.assertion).toBeLessThan(both.assertion);
    expect(after.change).toBe(both.change - 1);
  });

  it("does nothing to a document never filed", async () => {
    const report = await rewindFiling(local.db, "doc_none");
    expect(report.rewound).toBe(false);
  });
});

describe("rewinding a long filing", () => {
  it("stays within the statement's parameters", async () => {
    // Many claims at once: the fixture's filing, then its claims linked to each other.
    const fixture = loadFixture("mada-masr-muse");
    await seedDocument(local, fixture);
    receiptOf(await fileDocument(local.db, filingOf(fixture)));
    await local.db
      .run(sql`insert or ignore into claim_relation (claim_id, other_claim_id, kind)
      select a.id, b.id, 'refines' from claim a join claim b on a.id < b.id`);
    const report = await rewindFiling(local.db, fixture.doc.id);
    expect(report.rewound).toBe(true);
    expect(
      await local.db.get(sql`select count(*) as n from claim_relation`)
    ).toEqual({ n: 0 });
  });
});
