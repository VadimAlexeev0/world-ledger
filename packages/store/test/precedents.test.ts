import { localD1 } from "@world-ledger/db/local";
import type { LocalD1 } from "@world-ledger/db/local";
import { sql } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { precedentsFor, recordPrecedents } from "../src/cases/precedents";

// Precedents (LEARNING-PLAN.md §5): nearest first, each reaching only as far as its scope, never an
// operational action, three at most.

let local: LocalD1;

beforeEach(async () => {
  local = await localD1();
});

afterEach(async () => {
  await local.dispose();
});

let at = 1000;
const add = (
  id: string,
  c: {
    agent: string;
    scope: string;
    action?: string;
    fault?: string;
    story?: string;
    source?: string;
    kind?: string;
  }
) => {
  at += 1;
  return local.db
    .run(sql`insert into owner_case (id, action, status, subject_kind, subject_id,
    reason, fault, scope, author, agent, story_id, source_id, kind_key, created_at)
    values (${id}, ${c.action ?? "hide"}, 'done', 'claim', ${`cl_${id}`}, ${`why ${id}`},
      ${c.fault ?? "misattributed"}, ${c.scope}, 'owner', ${c.agent}, ${c.story ?? null},
      ${c.source ?? null}, ${c.kind ?? null}, ${at})`);
};

describe("precedents", () => {
  it("put the same story first, then the kind, then everywhere, three at most", async () => {
    await add("everywhere1", { agent: "story_editor", scope: "everywhere" });
    await add("kind1", {
      agent: "story_editor",
      scope: "kind",
      kind: "conflict",
    });
    await add("story1", {
      agent: "story_editor",
      scope: "record",
      story: "st_1",
    });
    await add("everywhere2", { agent: "story_editor", scope: "everywhere" });
    await add("other", {
      agent: "story_editor",
      scope: "record",
      story: "st_2",
    });
    const found = await precedentsFor(local.db, {
      agent: "story_editor",
      storyId: "st_1",
      kindKey: "conflict",
    });
    expect(found.map((p) => p.caseId)).toEqual([
      "story1",
      "kind1",
      "everywhere2",
    ]);
  });

  it("reach the reader through its source only when scoped to the source", async () => {
    await add("record", { agent: "reader", scope: "record", source: "src_1" });
    await add("source", { agent: "reader", scope: "source", source: "src_1" });
    await add("elsewhere", {
      agent: "reader",
      scope: "source",
      source: "src_2",
    });
    await add("editor", {
      agent: "story_editor",
      scope: "source",
      source: "src_1",
    });
    await add("paused", {
      agent: "reader",
      scope: "source",
      source: "src_1",
      action: "pause_source",
      fault: "operational",
    });
    const found = await precedentsFor(local.db, {
      agent: "reader",
      sourceId: "src_1",
    });
    expect(found.map((p) => p.caseId)).toEqual(["source"]);
  });

  it("are recorded once per session", async () => {
    await add("c1", { agent: "reader", scope: "everywhere" });
    const use = {
      sessionId: "ses_1",
      agent: "reader" as const,
      subjectId: "doc_1",
      caseIds: ["c1"],
    };
    await recordPrecedents(local.db, use);
    await recordPrecedents(local.db, use);
    expect(await local.db.get(sql`select count(*) as n from case_use`)).toEqual(
      { n: 1 }
    );
  });
});
