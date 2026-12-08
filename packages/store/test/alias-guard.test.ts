import { localD1 } from "@world-ledger/db/local";
import type { LocalD1 } from "@world-ledger/db/local";
import { sql } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { fileDocument } from "../src/filing/file";
import type { FilingReceipt } from "../src/filing/types";
import {
  attaching,
  filingOf,
  loadFixture,
  receiptOf,
  seedDocument,
} from "./helpers";
import type { Fixture } from "./helpers";

// A reference by ID can be wrong, or a metonym: in the seeded trial ledger the United States
// gained the alias "Sanaa" (findings.md §4), and the roster would then have offered it for every
// later mention of Yemen's capital. Wording joins an entity's aliases only when it shares a word
// with a name the entity has.

let local: LocalD1;
let base: Fixture;
let first: FilingReceipt;
let israel = "";

const aliasesOf = async (id: string) => {
  const rows = await local.db.all<{ alias: string }>(
    sql`select alias from entity_alias where entity_id = ${id}`
  );
  return rows.map((r) => r.alias);
};

beforeAll(async () => {
  local = await localD1();
  base = loadFixture("anadolu-haiku");
  await seedDocument(local, base);
  first = receiptOf(await fileDocument(local.db, filingOf(base)));
  const key = base.result.read.entities.find((e) => e.name === "Israel")?.key;
  israel = first.ids[key ?? ""] ?? "";
  const rename = (id: string, name: string, surface: string): Fixture => {
    const next = attaching(base, first, id);
    for (const e of next.result.read.entities) {
      if (e.key === key) {
        e.name = name;
        e.surface = surface;
      }
    }
    return next;
  };
  const second = rename("second-report", "Jerusalem", "Jerusalem");
  const third = rename(
    "third-report",
    "State of Israel",
    "the State of Israel"
  );
  for (const next of [second, third]) {
    // oxlint-disable-next-line no-await-in-loop -- filings go one at a time, as through the Ledger DO
    await seedDocument(local, next);
    // oxlint-disable-next-line no-await-in-loop -- filings go one at a time, as through the Ledger DO
    receiptOf(await fileDocument(local.db, filingOf(next)));
  }
});

afterAll(async () => {
  await local.dispose();
});

describe("aliases through references", () => {
  it("keeps a metonym out of the entity's aliases", async () => {
    expect(israel).not.toBe("");
    expect(await aliasesOf(israel)).not.toContain("Jerusalem");
  });

  it("adds a variant that shares a word with the entity's names", async () => {
    expect(await aliasesOf(israel)).toContain("State of Israel");
  });
});
