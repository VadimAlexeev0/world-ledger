import { localD1 } from "@world-ledger/db/local";
import type { LocalD1 } from "@world-ledger/db/local";
import { sql } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { correct } from "../src/correct";
import type { CorrectionOutcome, CorrectionRequest } from "../src/correct";
import { renameStatements } from "../src/editing/edit";
import { fileDocument } from "../src/filing/file";
import type { FilingReceipt } from "../src/filing/types";
import { runBatch } from "../src/statements";
import { filingOf, loadFixture, receiptOf, seedDocument } from "./helpers";

let local: LocalD1;
let filed: FilingReceipt;
let claimId = "";
let storyId = "";

beforeEach(async () => {
  local = await localD1();
  const fixture = loadFixture("anadolu-haiku");
  await seedDocument(local, fixture);
  filed = receiptOf(await fileDocument(local.db, filingOf(fixture)));
  claimId = filed.ids["c1"] ?? "";
  storyId = filed.touched.story?.[0] ?? "";
});

afterEach(async () => {
  await local.dispose();
});

const request = (
  key: string,
  action: CorrectionRequest["action"]
): CorrectionRequest => ({
  key,
  author: "owner",
  subject: { kind: "claim", id: claimId },
  action,
  reason: "test",
});

const visibility = async () => {
  const row = await local.db.get<{ v: string }>(
    sql`select visibility as v from claim where id = ${claimId}`
  );
  return row?.v;
};

const receipt = (outcome: CorrectionOutcome) => {
  if (!("receipt" in outcome)) {
    throw new Error(outcome.invalid.join("; "));
  }
  return outcome.receipt;
};

describe("correct", () => {
  it("hides a claim, records the correction, and marks its story", async () => {
    const done = receipt(await correct(local.db, request("k1", "hide")));
    expect(await visibility()).toBe("hidden");
    expect(done.visibility).toBe("hidden");
    expect(done.touched).toEqual({ claim: [claimId], story: [storyId] });
    expect(done.seq).toBeGreaterThan(filed.seq);
  });

  it("writes nothing when the same key comes again", async () => {
    const first = receipt(await correct(local.db, request("k1", "hide")));
    const again = receipt(await correct(local.db, request("k1", "hide")));
    expect(again.replayed).toBe(true);
    expect(again.seq).toBe(first.seq);
    const rows = await local.db.get<{ n: number }>(
      sql`select count(*) as n from correction`
    );
    expect(rows?.n).toBe(1);
  });

  it("undoes the latest correction, back to what it was before", async () => {
    receipt(await correct(local.db, request("k1", "hide")));
    receipt(await correct(local.db, request("k2", "delete")));
    expect(await visibility()).toBe("deleted");
    receipt(await correct(local.db, request("k3", "undo")));
    expect(await visibility()).toBe("hidden");
    receipt(await correct(local.db, request("k4", "undo")));
    expect(await visibility()).toBe("visible");
    const none = await correct(local.db, request("k5", "undo"));
    expect("invalid" in none).toBe(true);
  });

  it("refuses to hide what is already hidden, or a record that does not exist", async () => {
    receipt(await correct(local.db, request("k1", "hide")));
    expect("invalid" in (await correct(local.db, request("k2", "hide")))).toBe(
      true
    );
    const missing = await correct(local.db, {
      ...request("k3", "hide"),
      subject: { kind: "event", id: "ev_missing" },
    });
    expect(missing).toEqual({ invalid: ["no event ev_missing"] });
  });
});

const topicName = async () => {
  const row = await local.db.get<{ name: string; slug: string }>(
    sql`select name, slug from topic where id = 'tp_settlers'`
  );
  return row;
};

const rename = (key: string, name: string): CorrectionRequest => ({
  key,
  author: "owner",
  subject: { kind: "topic", id: "tp_settlers" },
  action: "rename",
  reason: "A party's name for the place",
  name,
});

describe("renaming a topic", () => {
  beforeEach(async () => {
    await local.db.run(sql`insert into topic (id, slug, name)
      values ('tp_settlers', 'settler-violence-in-judea-and-samaria',
        'Settler violence in Judea and Samaria'),
      ('tp_other', 'the-russia-ukraine-war', 'The Russia–Ukraine war')`);
  });

  it("renames it as a correction, and an undo puts the old name back", async () => {
    receipt(
      await correct(
        local.db,
        rename("rn-1", "Settler violence in the West Bank")
      )
    );
    expect(await topicName()).toEqual({
      name: "Settler violence in the West Bank",
      slug: "settler-violence-in-the-west-bank",
    });
    const row = await local.db.get<{ action: string; payload: string }>(sql`
      select action, payload from correction where subject_id = 'tp_settlers'`);
    expect(row?.action).toBe("rename");
    receipt(
      await correct(local.db, {
        ...rename("rn-undo", ""),
        action: "undo",
        reason: null,
      })
    );
    expect(await topicName()).toEqual({
      name: "Settler violence in Judea and Samaria",
      slug: "settler-violence-in-judea-and-samaria",
    });
  });

  it("refuses a name another topic has, a name too short, and hiding a topic", async () => {
    const taken = await correct(
      local.db,
      rename("rn-2", "The Russia–Ukraine war")
    );
    expect("invalid" in taken && taken.invalid[0]).toMatch(/tp_other/u);
    const short = await correct(local.db, rename("rn-3", "  x "));
    expect("invalid" in short).toBe(true);
    const hide = await correct(local.db, {
      ...rename("rn-4", ""),
      action: "hide",
    });
    expect("invalid" in hide && hide.invalid[0]).toMatch(/rename it/u);
  });
});

describe("an editor renaming a topic", () => {
  beforeEach(async () => {
    await local.db.run(sql`insert into topic (id, slug, name)
      values ('tp_settlers', 'settler-violence-in-judea-and-samaria',
        'Settler violence in Judea and Samaria'),
      ('tp_other', 'the-russia-ukraine-war', 'The Russia–Ukraine war')`);
  });

  it("writes the rename as its session's correction, which the owner can undo", async () => {
    const renamed = await renameStatements(
      local.db,
      [
        {
          id: "tp_settlers",
          name: "Settler violence in the West Bank",
          why: "A party's name for the place",
        },
        { id: "tp_other", name: "Settler violence in the West Bank", why: "x" },
      ],
      "ses_editor"
    );
    await runBatch(local.db, renamed.statements);
    const now = await topicName();
    expect(now?.name).toBe("Settler violence in the West Bank");
    const row = await local.db.get<{ author: string; reason: string }>(sql`
      select author, reason from correction where subject_id = 'tp_settlers'`);
    expect(row).toEqual({
      author: "ses_editor",
      reason: "A party's name for the place",
    });
    // The second rename asked for a name the first had taken: left out, with a note.
    expect(renamed.notes).toEqual([expect.stringMatching(/left out/u)]);
    receipt(
      await correct(local.db, {
        ...rename("ed-undo", ""),
        action: "undo",
        reason: null,
      })
    );
    const restored = await topicName();
    expect(restored?.name).toBe("Settler violence in Judea and Samaria");
  });
});
