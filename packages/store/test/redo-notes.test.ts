import { localD1 } from "@world-ledger/db/local";
import type { LocalD1 } from "@world-ledger/db/local";
import { sql } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { pendingNotes, settleNotes } from "../src/cases/redo";

// A redo's note waits for its subject's next editor, which settles it with what came of the run.

let local: LocalD1;

beforeEach(async () => {
  local = await localD1();
});

afterEach(async () => {
  await local.dispose();
});

const note = (id: string, subject: string, at: number) =>
  local.db
    .run(sql`insert into owner_case (id, action, status, subject_kind, subject_id, reason,
    fault, scope, author, created_at)
    values (${id}, 'redo', 'done', 'story', ${subject}, ${`note ${id}`}, 'prose', 'record', 'owner', ${at})`);

describe("redo notes", () => {
  it("are read for their subject while fresh, and settled once", async () => {
    const now = Date.now();
    await note("cs_1", "st_1", now - 1000);
    await note("cs_2", "st_2", now - 1000);
    await note("cs_old", "st_1", now - 7 * 60 * 60 * 1000);
    expect(await pendingNotes(local.db, "story", "st_1", now)).toEqual([
      { caseId: "cs_1", note: "note cs_1" },
    ]);
    await settleNotes(local.db, ["cs_1"], {
      sessionId: "ses_1",
      status: "done",
      outcome: "revised",
      revisionBefore: 3,
      revisionAfter: 4,
    });
    expect(await pendingNotes(local.db, "story", "st_1", now)).toEqual([]);
  });
});
