import { localD1 } from "@world-ledger/db/local";
import type { LocalD1 } from "@world-ledger/db/local";
import { sql } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { openFlag, settleFlag } from "../src/flags";

// A flag's verdict (LEARNING-PLAN.md §4): settled once, dismissed with its reason.

let local: LocalD1;

beforeEach(async () => {
  local = await localD1();
  await local.db.run(
    sql`insert into marker (id, subject_kind, subject_id, kind, origin, reason)
        values ('mk_1', 'entity', 'ent_1', 'duplicate_suspected', 'rule', 'Two names, one thing')`
  );
});

afterEach(async () => {
  await local.dispose();
});

describe("a flag's verdict", () => {
  it("dismisses an open flag once, with its reason", async () => {
    expect(await openFlag(local.db, "mk_1")).toMatchObject({
      subjectKind: "entity",
      kind: "duplicate_suspected",
    });
    expect(
      await settleFlag(local.db, "mk_1", {
        status: "dismissed",
        dismissal: "Two different ministries",
      })
    ).toBe(true);
    expect(await openFlag(local.db, "mk_1")).toBeNull();
    expect(await settleFlag(local.db, "mk_1", { status: "resolved" })).toBe(
      false
    );
    const row = await local.db.get<{ status: string; dismissal: string }>(
      sql`select status, dismissal from marker where id = 'mk_1'`
    );
    expect(row).toEqual({
      status: "dismissed",
      dismissal: "Two different ministries",
    });
  });
});
