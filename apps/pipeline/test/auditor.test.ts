import { readFileSync } from "node:fs";
import path from "node:path";

import type { Model, ModelReply } from "@world-ledger/agents/harness/model";
import { localD1 } from "@world-ledger/db/local";
import type { LocalD1 } from "@world-ledger/db/local";
import { document, source } from "@world-ledger/db/schema/ingest";
import { keyStory } from "@world-ledger/domain/contracts/story";
import type { Edition } from "@world-ledger/domain/contracts/story";
import { applyAudit } from "@world-ledger/store/audit/apply";
import { editorPorts } from "@world-ledger/store/editing/ports";
import { loadStoryView } from "@world-ledger/store/editing/view";
import { fileDocument } from "@world-ledger/store/filing/file";
import type { Filing } from "@world-ledger/store/filing/types";
import { sql } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { runAudit } from "../src/auditor/run";

// The auditor's story session as the Workflow runs it, with a scripted model: the real spec,
// checks, ports and writer over a local D1 holding one filed document with an edition.

interface Fixture {
  sessionId: string;
  doc: {
    id: string;
    url: string;
    title: string | null;
    language: string | null;
    publishedAt: number;
    source: {
      id: string;
      name: string;
      bloc: string;
      originGroup: string;
      country: string;
      language: string;
    };
  };
  result: Filing["result"];
}

const fixture = JSON.parse(
  readFileSync(
    path.join(
      import.meta.dirname,
      "../../../packages/store/test/fixtures/anadolu-haiku.json"
    ),
    "utf-8"
  )
) as Fixture;

const LINE = "The first claim, as the editor wrote it.";

let local: LocalD1;
let storyId = "";
let claims: string[] = [];

beforeEach(async () => {
  local = await localD1();
  const { doc } = fixture;
  await local.db.insert(source).values({
    id: doc.source.id,
    name: doc.source.name,
    homepage: `https://${doc.source.id}.example`,
    kind: "outlet",
    originGroup: doc.source.originGroup,
    bloc: doc.source.bloc,
    country: doc.source.country,
    language: doc.source.language,
    feeds: [],
  });
  await local.db.insert(document).values({
    id: doc.id,
    sourceId: doc.source.id,
    url: doc.url,
    fingerprint: doc.id,
    title: doc.title,
    language: doc.language,
    publishedAt: new Date(doc.publishedAt),
    status: "fetched",
  });
  const outcome = await fileDocument(local.db, {
    sessionId: fixture.sessionId,
    doc: { id: doc.id, sourceId: doc.source.id, language: doc.language },
    result: fixture.result,
  });
  if (!("receipt" in outcome)) {
    throw new Error("the fixture did not file");
  }
  const { ids, touched } = outcome.receipt;
  storyId = touched.story?.[0] ?? "";
  claims = [ids["c1"] ?? "", ids["c2"] ?? "", ids["c3"] ?? ""];
  const edition: Edition = {
    title: "A story",
    template: "conflict",
    status: "developing",
    significance: 2,
    standfirst: [
      { text: LINE, cites: [claims[0] ?? ""], check: { status: "confirmed" } },
    ],
    blocks: [],
    eventHeadlines: {},
  };
  await local.db
    .run(sql`insert into edition (subject_kind, subject_id, revision, body)
    values ('story', ${storyId}, 1, ${JSON.stringify(edition)})`);
  await local.db.run(sql`update story set revision = 1 where id = ${storyId}`);
});

afterEach(async () => {
  await local.dispose();
});

const reply = (tool: string, input: unknown): ModelReply => ({
  message: {
    role: "assistant",
    content: "",
    tool_calls: [
      {
        id: `call_${tool}`,
        type: "function",
        function: { name: tool, arguments: JSON.stringify(input) },
      },
    ],
  },
  finish: "tool_calls",
  usage: {
    inputTokens: 10,
    cachedTokens: 0,
    outputTokens: 5,
    reasoningTokens: 0,
    costUsd: 0.0001,
  },
  provider: "test",
  latencyMs: 1,
});

/** The auditor's two turns: findings with edits by the story's keys, then a confirmation. */
const scripted = (keyOf: (id: string) => string): Model => {
  const queue = [
    reply("submit_audit", {
      findings: [
        {
          check: "misstated_standing",
          about: [keyOf(claims[0] ?? "")],
          note: "Reads more certain than its claim",
          fix: {
            kind: "prose",
            before: LINE,
            sentences: [
              {
                text: "A plainer first sentence.",
                cites: [keyOf(claims[0] ?? "")],
              },
            ],
          },
        },
        {
          check: "incoherent_link",
          about: [keyOf(claims[1] ?? "")],
          note: "Rival accounts left unlinked",
          fix: {
            kind: "relink",
            claim: keyOf(claims[1] ?? ""),
            other: keyOf(claims[2] ?? ""),
            relation: "competes",
          },
        },
        {
          check: "duplicate",
          about: [keyOf(claims[2] ?? "")],
          note: "No document makes this claim",
          fix: { kind: "hide", record: keyOf(claims[2] ?? "") },
        },
      ],
      summary: "Sound, with one overstatement.",
    }),
    reply("submit_check", { verdict: "confirm" }),
  ];
  return () => {
    const next = queue.shift();
    return next
      ? Promise.resolve(next)
      : Promise.reject(new Error("the script ran out"));
  };
};

describe("runAudit", () => {
  it("applies the safe fixes through the writer and proposes the rest", async () => {
    const view = await loadStoryView(local.db, storyId);
    if (!view) {
      throw new Error("no story");
    }
    const keys = keyStory(view);
    const errors: string[] = [];
    const ending = await runAudit({
      sessionId: "ses_audit",
      storyId,
      step: (_name, _kind, work) => work(),
      load: () => loadStoryView(local.db, storyId),
      ports: editorPorts(local.db),
      model: scripted((id) => keys.key.get(id) ?? id),
      record: (turn) => {
        errors.push(...turn.errors);
        return Promise.resolve();
      },
      audit: (write) => applyAudit(local.db, write),
    });
    expect(errors).toEqual([]);
    expect(ending.status).toBe("done");
    expect(ending.outcome).toMatch(/^3 findings: 2 applied, 1 proposed/u);
    const row = await local.db.get<{ body: string }>(
      sql`select body from edition where subject_id = ${storyId} and revision = 1`
    );
    const stored = JSON.parse(row?.body ?? "{}") as Edition;
    expect(stored.standfirst[0]?.text).toBe("A plainer first sentence.");
  });
});
