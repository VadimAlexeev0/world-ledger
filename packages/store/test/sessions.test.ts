import type { TurnRecord } from "@world-ledger/agents/harness/session";
import { localD1 } from "@world-ledger/db/local";
import type { LocalD1 } from "@world-ledger/db/local";
import { sql } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import {
  closeSession,
  endDocument,
  markEditorFailure,
  openEditorSession,
  openSession,
  recordTurn,
} from "../src/sessions";
import { loadFixture, seedDocument } from "./helpers";

let local: LocalD1;
const fixture = loadFixture("anadolu-haiku");
const documentId = fixture.doc.id;
const subject = { id: "ses_1", agent: "reader" as const, documentId };

beforeEach(async () => {
  local = await localD1();
  await seedDocument(local, fixture);
});

afterEach(async () => {
  await local.dispose();
});

const usage = (costUsd: number) => ({
  inputTokens: 100,
  cachedTokens: 50,
  outputTokens: 20,
  reasoningTokens: 10,
  costUsd,
});

const turn = (n: number, outcome: TurnRecord["outcome"]): TurnRecord => ({
  n,
  phase: "scope",
  model: "meta/muse-spark-1.3-contributor",
  effort: "low",
  provider: "Meta",
  usage: usage(0.001),
  latencyMs: 900,
  finish: "tool_calls",
  outcome,
  errors: [],
});

const documentRow = () =>
  local.db.get<{ status: string; reason: string | null }>(
    sql`select status, failure_reason as reason from document where id = ${documentId}`
  );

describe("session records", () => {
  it("opens once, records each turn once, and keeps running totals", async () => {
    await openSession(local.db, subject);
    await openSession(local.db, subject);
    const opened = await documentRow();
    expect(opened?.status).toBe("processing");
    await recordTurn(local.db, "ses_1", turn(1, "rejected"), usage(0.001));
    // A retried step records its turn again: the row is replaced, not doubled.
    await recordTurn(local.db, "ses_1", turn(1, "accepted"), usage(0.002));
    const turns = await local.db.all<{ outcome: string }>(
      sql`select outcome from agent_turn where session_id = 'ses_1'`
    );
    expect(turns).toEqual([{ outcome: "accepted" }]);
    await closeSession(local.db, "ses_1", {
      status: "done",
      outcome: "filed at clock 1",
      revised: true,
      transcriptKey: "sessions/ses_1.json",
    });
    const session = await local.db.get<{
      turns: number;
      cost: number;
      status: string;
      changes: number;
    }>(sql`
      select turns, cost_usd as cost, status, check_changes as changes
      from agent_session where id = 'ses_1'`);
    expect(session).toEqual({
      turns: 1,
      cost: 0.002,
      status: "done",
      changes: 1,
    });
  });

  it("ends a failed document with its reason and a marker, and leaves a processed one", async () => {
    await openSession(local.db, subject);
    await endDocument(local.db, {
      documentId,
      sessionId: "ses_1",
      status: "failed",
      reason: "turn budget of 24 spent",
    });
    expect(await documentRow()).toEqual({
      status: "failed",
      reason: "turn budget of 24 spent",
    });
    const markers = await local.db.all<{ kind: string; subject: string }>(
      sql`select kind, subject_id as subject from marker`
    );
    expect(markers).toEqual([{ kind: "session_failure", subject: documentId }]);

    await local.db.run(
      sql`update document set status = 'processed' where id = ${documentId}`
    );
    await endDocument(local.db, {
      documentId,
      sessionId: "ses_1",
      status: "skipped",
      reason: "late",
    });
    const kept = await documentRow();
    expect(kept?.status).toBe("processed");
  });

  it("resolves a failure left on a subject once the same agent finishes on it", async () => {
    const story = { subjectKind: "story" as const, subjectId: "st_1" };
    const markers = () =>
      local.db.all<{ status: string }>(
        sql`select status from marker where subject_id = 'st_1' order by created_at`
      );
    await openEditorSession(local.db, {
      id: "ses_a",
      agent: "story_editor",
      ...story,
    });
    await markEditorFailure(local.db, {
      ...story,
      sessionId: "ses_a",
      reason: "stopped",
    });
    await closeSession(local.db, "ses_a", {
      status: "failed",
      outcome: "stopped",
      revised: false,
      transcriptKey: null,
    });
    expect(await markers()).toEqual([{ status: "open" }]);
    // An audit of the story finishing does not redo the editor's work.
    await openEditorSession(local.db, {
      id: "ses_x",
      agent: "auditor",
      ...story,
    });
    await closeSession(local.db, "ses_x", {
      status: "done",
      outcome: "2 findings",
      revised: false,
      transcriptKey: null,
    });
    expect(await markers()).toEqual([{ status: "open" }]);
    await openEditorSession(local.db, {
      id: "ses_b",
      agent: "story_editor",
      ...story,
    });
    await closeSession(local.db, "ses_b", {
      status: "done",
      outcome: "edition 2",
      revised: false,
      transcriptKey: null,
    });
    expect(await markers()).toEqual([{ status: "resolved" }]);
  });
});
