import { localD1 } from "@world-ledger/db/local";
import type { LocalD1 } from "@world-ledger/db/local";
import { sql } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { flagPrecision, selfStartReason } from "../src/learning/regulate";

// Self-regulation (LEARNING-PLAN.md §8): the teacher starts on five new cases about one agent, on a
// live lesson whose fault came back twice, or weekly while a case waits; never beside an open run,
// nor within hours of its own last run. A kind of flag is tuned under one in two after ten.

let local: LocalD1;

beforeEach(async () => {
  local = await localD1();
});

afterEach(async () => {
  await local.dispose();
});

const NOW = 1_800_000_000_000;
const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;

let at = NOW - DAY;
const addCase = (id: string, agent = "reader", fault = "misattributed") => {
  at += 1;
  return local.db
    .run(sql`insert into owner_case (id, action, status, subject_kind, subject_id, reason, fault,
    scope, author, agent, created_at)
    values (${id}, 'hide', 'done', 'claim', ${`cl_${id}`}, ${`why ${id}`}, ${fault}, 'record',
      'owner', ${agent}, ${at})`);
};

const addRun = (
  id: string,
  startedAt: number,
  { status = "done", by = "owner", trial = false } = {}
) =>
  local.db
    .run(sql`insert into teacher_run (id, status, started_by, started_at, trial)
    values (${id}, ${status}, ${by}, ${startedAt}, ${trial ? 1 : 0})`);

describe("the teacher's own start", () => {
  it("waits for a case", async () => {
    expect(await selfStartReason(local.db, NOW)).toBeNull();
  });

  it("starts on five new cases about one agent", async () => {
    await addRun("tch_owner", NOW - HOUR);
    for (const id of ["a", "b", "c", "d"]) {
      // oxlint-disable-next-line no-await-in-loop -- a few rows, in order
      await addCase(id);
    }
    expect(await selfStartReason(local.db, NOW)).toBeNull();
    await addCase("e");
    expect(await selfStartReason(local.db, NOW)).toBe(
      "5 new cases about the reader."
    );
  });

  it("looks weekly while any case waits", async () => {
    await addCase("a", "story_editor");
    await addRun("tch_old", NOW - 8 * DAY);
    expect(await selfStartReason(local.db, NOW)).toBe(
      "The weekly look: 1 case waits."
    );
    await addRun("tch_recent", NOW - DAY);
    expect(await selfStartReason(local.db, NOW)).toBeNull();
  });

  it("does not count a trial as the weekly look", async () => {
    await addCase("a");
    await addRun("tch_trial", NOW - HOUR, { by: "session", trial: true });
    expect(await selfStartReason(local.db, NOW)).toBe(
      "The weekly look: 1 case waits."
    );
  });

  it("never starts beside an open run, nor soon after its own", async () => {
    for (const id of ["a", "b", "c", "d", "e"]) {
      // oxlint-disable-next-line no-await-in-loop -- a few rows, in order
      await addCase(id);
    }
    await addRun("tch_open", NOW - DAY, { status: "replaying" });
    expect(await selfStartReason(local.db, NOW)).toBeNull();
    await local.db.run(sql`delete from teacher_run`);
    await addRun("tch_self", NOW - HOUR, { by: "self", status: "failed" });
    expect(await selfStartReason(local.db, NOW)).toBeNull();
    expect(await selfStartReason(local.db, NOW + 6 * HOUR)).toBe(
      "5 new cases about the reader."
    );
  });

  it("reopens a live lesson whose fault came back twice", async () => {
    await addRun("tch_owner", NOW - HOUR);
    await local.db
      .run(sql`insert into owner_case (id, action, status, subject_kind, subject_id,
      reason, fault, scope, author, agent, seen_by, created_at)
      values ('taught', 'hide', 'done', 'claim', 'cl_t', 'why', 'misattributed', 'record', 'owner',
        'reader', 'tch_before', ${NOW - 3 * DAY})`);
    await local.db
      .run(sql`insert into prompt_revision (id, agent, n, kind, status, title, parts,
      shipped, author, cases, live_at, created_at)
      values ('pr_lesson', 'reader', 5, 'lesson', 'live', 'Name the speaker', '{}', 'reader-11',
        'tch_before', '["taught"]', ${NOW - 2 * DAY}, ${NOW - 2 * DAY})`);
    await addCase("again1");
    await addCase("other", "reader", "out_of_scope");
    expect(await selfStartReason(local.db, NOW)).toBeNull();
    await addCase("again2");
    expect(await selfStartReason(local.db, NOW)).toBe(
      'Lesson r5 of the reader ("Name the speaker") did not hold: its fault came back 2 times since it went live.'
    );
  });
});

const verdicts = (kind: string, confirmed: number, dismissed: number) => [
  ...Array.from({ length: confirmed }, () => ({
    action: "flag_confirm",
    before: { flag: { kind } },
  })),
  ...Array.from({ length: dismissed }, () => ({
    action: "flag_dismiss",
    before: { flag: { kind } },
  })),
];

describe("flag precision", () => {
  it("tunes a kind right less than half the time after ten verdicts", () => {
    const found = flagPrecision([
      ...verdicts("duplicate_suspected", 4, 6),
      ...verdicts("note", 3, 6),
      ...verdicts("refusal", 5, 5),
    ]);
    expect(found).toEqual([
      { kind: "duplicate_suspected", confirmed: 4, dismissed: 6, tuned: true },
      { kind: "refusal", confirmed: 5, dismissed: 5, tuned: false },
      { kind: "note", confirmed: 3, dismissed: 6, tuned: false },
    ]);
  });
});
