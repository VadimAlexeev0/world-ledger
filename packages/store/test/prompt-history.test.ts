import { localD1 } from "@world-ledger/db/local";
import type { LocalD1 } from "@world-ledger/db/local";
import { sql } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { SHIPPED_PROMPTS } from "../src/playground/config";
import {
  liveRevision,
  makeLive,
  mergeParts,
  rollBack,
  saveRevision,
  syncPromptHistory,
} from "../src/prompts/history";

// Prompts under version control (LEARNING-PLAN.md §6.1): the code seeds r1; drafts go live by a
// decision; a rollback is a new revision; a new version from the code is imported on top, with the
// changes made live since carried across, or waits with its conflicts.

let local: LocalD1;

beforeEach(async () => {
  local = await localD1();
});

afterEach(async () => {
  await local.dispose();
});

const READER = SHIPPED_PROMPTS.reader.parts;
// A phrase the scope part has once, and the lesson that sharpens it.
const FIND = READER.scope.slice(0, 40);
const REPLACE = `${FIND} (a lesson)`;
const by = { by: "owner", why: "because" };

/** The code's prompt sets with the reader's changed, as a deploy with reader-12 would bring. */
const codeWith = (version: string, parts: Record<string, string>) => ({
  ...SHIPPED_PROMPTS,
  reader: { version, parts: { ...READER, ...parts } },
});

const liveField = async (field: "n" | "id") => {
  const live = await liveRevision(local.db, "reader");
  return live?.[field];
};

const statuses = () =>
  local.db.all<{ n: number; kind: string; status: string }>(
    sql`select n, kind, status from prompt_revision where agent = 'reader' order by n`
  );

describe("the prompt history", () => {
  it("seeds r1 from the code, live, once", async () => {
    await syncPromptHistory(local.db);
    await syncPromptHistory(local.db);
    const live = await liveRevision(local.db, "reader");
    expect(live?.n).toBe(1);
    expect(live?.parts).toEqual(READER);
    expect(await statuses()).toEqual([
      { n: 1, kind: "shipped", status: "live" },
    ]);
  });

  it("makes a draft live, retires the old, and rolls back as a new revision", async () => {
    await syncPromptHistory(local.db);
    const draft = await saveRevision(local.db, {
      agent: "reader",
      parts: { scope: `${READER.scope}\\nA lesson.` },
      kind: "lesson",
      status: "proposed",
      title: "A lesson",
      why: "two cases",
      author: "tch_1",
    });
    expect(await makeLive(local.db, { id: draft.id, ...by })).toEqual({
      ok: true,
      revision: draft.id,
    });
    expect(await liveField("n")).toBe(2);
    const first = `pr_reader_${SHIPPED_PROMPTS.reader.version}`;
    const back = await rollBack(local.db, { to: first, ...by });
    expect(back.ok).toBe(true);
    const live = await liveRevision(local.db, "reader");
    expect(live?.n).toBe(3);
    expect(live?.parts).toEqual(READER);
    expect(await statuses()).toEqual([
      { n: 1, kind: "shipped", status: "retired" },
      { n: 2, kind: "lesson", status: "retired" },
      { n: 3, kind: "rollback", status: "live" },
    ]);
  });

  it("carries a live lesson into a new version from the code", async () => {
    await syncPromptHistory(local.db);
    const lesson = await saveRevision(local.db, {
      agent: "reader",
      parts: { scope: READER.scope.replace(FIND, REPLACE) },
      edits: [{ part: "scope", find: FIND, replace: REPLACE }],
      kind: "lesson",
      status: "proposed",
      title: "Scope first",
      why: "cases",
      author: "tch_1",
    });
    await makeLive(local.db, { id: lesson.id, ...by });
    // The code changes the same part elsewhere and another part.
    const scope = `${READER.scope}\\nNew code rule.`;
    const [outcome] = await syncPromptHistory(
      local.db,
      () => new Date(),
      codeWith("reader-99", { scope, read: `${READER.read}\\nMore.` })
    );
    expect(outcome?.did).toBe("imported");
    const live = await liveRevision(local.db, "reader");
    expect(live?.shipped).toBe("reader-99");
    expect(live?.parts.scope).toContain(REPLACE);
    expect(live?.parts.scope).toContain("New code rule.");
    expect(live?.parts.read).toContain("More.");
  });

  it("holds an import whose carried edit no longer fits, and keeps the live prompt", async () => {
    await syncPromptHistory(local.db);
    const lesson = await saveRevision(local.db, {
      agent: "reader",
      parts: { scope: READER.scope.replace(FIND, REPLACE) },
      edits: [{ part: "scope", find: FIND, replace: REPLACE }],
      kind: "lesson",
      status: "proposed",
      title: "Scope first",
      why: "cases",
      author: "tch_1",
    });
    await makeLive(local.db, { id: lesson.id, ...by });
    const [outcome] = await syncPromptHistory(
      local.db,
      () => new Date(),
      codeWith("reader-99", { scope: "Rewritten from scratch." })
    );
    expect(outcome?.did).toBe("conflict");
    expect(await liveField("id")).toBe(lesson.id);
  });
});

describe("a three-way merge of prompt parts", () => {
  it("takes the side that changed, and skips an edit already folded in", () => {
    const merged = mergeParts(
      { a: "x", b: "y" },
      { a: "x2", b: "y" },
      { a: "x", b: "y3 x2" },
      [{ part: "a", find: "x", replace: "x2" }],
      "theirs"
    );
    expect(merged).toEqual({ parts: { a: "x2", b: "y3 x2" }, conflicts: [] });
  });
});
