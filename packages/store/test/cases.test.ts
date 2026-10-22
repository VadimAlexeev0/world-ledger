import { localD1 } from "@world-ledger/db/local";
import type { LocalD1 } from "@world-ledger/db/local";
import { sql } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { precedentsFor } from "../src/cases/precedents";
import { trialCase, withCase, withCases } from "../src/cases/record";
import type { Why } from "../src/cases/record";
import { fileDocument } from "../src/filing/file";
import type { FilingReceipt } from "../src/filing/types";
import { unreadCases } from "../src/learning/teacher";
import { filingOf, loadFixture, receiptOf, seedDocument } from "./helpers";
import type { Fixture } from "./helpers";

// The owner's cases (LEARNING-PLAN.md §3): each action that goes through leaves one, with the
// reader's session, model and prompt revision found from the record; a failed action leaves none.

let local: LocalD1;
let fixture: Fixture;
let filed: FilingReceipt;

beforeEach(async () => {
  local = await localD1();
  fixture = loadFixture("anadolu-haiku");
  await seedDocument(local, fixture);
  filed = receiptOf(await fileDocument(local.db, filingOf(fixture)));
  // The reader's session that filed it, as production records one.
  await local.db.run(
    sql`insert into agent_session (id, agent, subject_kind, subject_id, status, prompt_revision)
        values (${fixture.sessionId}, 'reader', 'document', ${fixture.doc.id}, 'done', 'pr_reader_r1')`
  );
  await local.db.run(
    sql`insert into agent_turn (session_id, n, phase, model, input_tokens, cached_tokens,
        output_tokens, reasoning_tokens, cost_usd, latency_ms, outcome)
        values (${fixture.sessionId}, 1, 'read', 'anthropic/claude-haiku-5-5', 1, 0, 1, 0, 0, 1, 'ok')`
  );
});

afterEach(async () => {
  await local.dispose();
});

const why = (fault: Why["fault"]): Why => ({
  reason: "The speaker is the ministry, not the president",
  fault,
  scope: "source",
});

const cases = () =>
  local.db.all<{
    action: string;
    status: string;
    agent: string | null;
    session_id: string | null;
    model: string | null;
    prompt_revision: string | null;
    source_id: string | null;
    story_id: string | null;
    subject_label: string | null;
    outcome: string | null;
  }>(
    sql`select action, status, agent, session_id, model, prompt_revision, source_id, story_id,
        subject_label, outcome from owner_case order by created_at`
  );

describe("an owner's case", () => {
  it("captures the reader's session, model and prompt revision behind a claim", async () => {
    const claimId = filed.ids["c1"] ?? "";
    const result = await withCase(
      local.db,
      {
        action: "hide",
        subject: { kind: "claim", id: claimId },
        why: why("misattributed"),
        author: "owner",
      },
      () => Promise.resolve({ seq: 7 })
    );
    expect(result).toEqual({ seq: 7 });
    const [row] = await cases();
    expect(row).toMatchObject({
      action: "hide",
      status: "done",
      agent: "reader",
      session_id: fixture.sessionId,
      model: "anthropic/claude-haiku-5-5",
      prompt_revision: "pr_reader_r1",
      source_id: fixture.doc.source.id,
      story_id: filed.touched.story?.[0],
      outcome: JSON.stringify({ seq: 7 }),
    });
    expect(row?.subject_label).toMatch(/^Claim: /u);
  });

  it("names the story editor for a trust label", async () => {
    await withCase(
      local.db,
      {
        action: "rejudge",
        subject: { kind: "claim", id: filed.ids["c1"] ?? "" },
        why: why("wrong_standing"),
        author: "owner",
      },
      () => Promise.resolve(null)
    );
    const [row] = await cases();
    expect(row?.agent).toBe("story_editor");
  });

  it("leaves no case when the action fails", async () => {
    await expect(
      withCase(
        local.db,
        {
          action: "delete",
          subject: { kind: "claim", id: filed.ids["c1"] ?? "" },
          why: why("unfaithful"),
          author: "owner",
        },
        () => Promise.reject(new Error("the writer said no"))
      )
    ).rejects.toThrow("the writer said no");
    expect(await cases()).toEqual([]);
  });

  it("keeps a case for each subject of one action", async () => {
    await withCases(
      local.db,
      { action: "read_now", why: why("operational"), author: "owner" },
      [
        { kind: "document", id: fixture.doc.id },
        { kind: "source", id: fixture.doc.source.id },
      ],
      () => Promise.resolve({ started: [fixture.doc.id] })
    );
    const rows = await cases();
    expect(rows.map((r) => [r.status, r.source_id])).toEqual([
      ["done", fixture.doc.source.id],
      ["done", fixture.doc.source.id],
    ]);
  });

  it("keeps a trial case from production's sessions, for a trial teacher only", async () => {
    const claimId = filed.ids["c1"] ?? "";
    const written = await trialCase(
      local.db,
      { kind: "claim", id: claimId },
      { ...why("misattributed"), scope: "everywhere" }
    );
    expect(written).toMatchObject({
      agent: "reader",
      sessionId: fixture.sessionId,
    });
    const [row] = await cases();
    expect(row).toMatchObject({ action: "note", status: "trial" });
    expect(await precedentsFor(local.db, { agent: "reader" })).toEqual([]);
    expect(await unreadCases(local.db, "reader")).toEqual([]);
    const trial = await unreadCases(local.db, "reader", true);
    expect(trial.map((c) => c.id)).toEqual([written.id]);
  });
});
