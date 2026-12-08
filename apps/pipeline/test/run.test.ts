import type { Model, ModelReply } from "@world-ledger/agents/harness/model";
import type { TurnRecord } from "@world-ledger/agents/harness/session";
import type { ReaderContext } from "@world-ledger/agents/reader/ports";
import { localD1 } from "@world-ledger/db/local";
import type { LocalD1 } from "@world-ledger/db/local";
import { document, source } from "@world-ledger/db/schema/ingest";
import { splitSentences } from "@world-ledger/domain/sentences";
import { fileDocument } from "@world-ledger/store/filing/file";
import type { Filing, FilingReceipt } from "@world-ledger/store/filing/types";
import { readerPorts } from "@world-ledger/store/ports";
import { sql } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { CONFLICT_TURNS, runReader } from "../src/reader/run";
import type { ReaderDeps, StepRunner } from "../src/reader/run";

// The reader session as the Workflow runs it, with a scripted model: the real reader spec, the
// real checks, ports and writer over a local D1.

const BODY =
  "Kestrian aircraft struck a fuel depot in Aram on Saturday, the Aramean defence ministry said. The ministry said 12 people were killed in the strike. Kestria's army said it hit a military target.";
const PUBLISHED = new Date("2026-10-18T10:00:00Z");

let local: LocalD1;

const seed = async (id: string, sourceId: string) => {
  await local.db
    .insert(source)
    .values({
      id: sourceId,
      name: sourceId,
      homepage: `https://${sourceId}.example`,
      kind: "outlet",
      originGroup: sourceId,
      bloc: "west",
      country: "GB",
      language: "en",
      feeds: [],
    })
    .onConflictDoNothing();
  await local.db.insert(document).values({
    id,
    sourceId,
    url: `https://${sourceId}.example/${id}`,
    fingerprint: id,
    title: "Strike on Aram",
    language: "en",
    publishedAt: PUBLISHED,
    status: "processing",
  });
};

const contextOf = (id: string, sourceId: string): ReaderContext => ({
  doc: {
    id,
    url: `https://${sourceId}.example/${id}`,
    title: "Strike on Aram",
    publishedAt: PUBLISHED,
    language: "en",
    source: {
      id: sourceId,
      name: sourceId,
      kind: "outlet",
      bloc: "west",
      originGroup: sourceId,
      country: "GB",
    },
    body: BODY,
  },
  sentences: splitSentences(BODY),
  ports: readerPorts(local.db, { search: () => Promise.resolve([]) }),
});

const READ = {
  entities: [
    {
      key: "e1",
      ref: null,
      surface: "Kestrian",
      name: "Kestria",
      type: "state",
      description: "a state",
    },
    {
      key: "e2",
      ref: null,
      surface: "Aram",
      name: "Aram",
      type: "place",
      description: "a town",
    },
    {
      key: "e3",
      ref: null,
      surface: "the Aramean defence ministry",
      name: "Aramean Defence Ministry",
      type: "organization",
      description: "a defence ministry",
    },
  ],
  occurrences: [
    {
      key: "o1",
      headline: "Kestrian aircraft strike fuel depot in Aram",
      type: "conflict.airstrike",
      when: { date: "2026-10-17", precision: "day" },
      place: "e2",
      participants: [
        { entity: "e1", role: "actor" },
        { entity: "e2", role: "location" },
      ],
      impact: "high",
    },
  ],
  claims: [
    {
      key: "c1",
      occurrence: "o1",
      proposition: "Kestrian aircraft struck a fuel depot in Aram",
      modality: "fact",
      central: true,
      assertions: [
        {
          actor: "e3",
          actor_label: "the Aramean defence ministry",
          stance: "asserts",
          cite: { sentences: [1] },
        },
      ],
    },
    {
      key: "c2",
      occurrence: "o1",
      proposition: "12 people were killed in the strike",
      modality: "fact",
      central: true,
      high_impact: "casualties",
      quantity: { value: 12, bound: "exact", measure: "people killed" },
      assertions: [
        {
          actor: "e3",
          actor_label: "the ministry",
          stance: "asserts",
          cite: { sentences: [2] },
        },
      ],
    },
  ],
  done: true,
};

const NEW_STORY = {
  occurrences: [
    { key: "o1", decision: "new_story", story_title: "Kestria strikes Aram" },
  ],
  updates: [
    {
      occurrence: "o1",
      headline: "Kestrian strike on an Aram fuel depot kills 12",
      claims: ["c1", "c2"],
    },
  ],
};

// A writer that refuses every filing.
const refuse = () =>
  Promise.resolve({
    invalid: ["o1: ev_x is no longer in the ledger"],
    gone: ["ev_x"],
  });

// What a filing held back for a test answers in its place.
const HELD: FilingReceipt = {
  seq: 0,
  ids: {},
  touched: {},
  impact: {},
  replayed: false,
  notes: [],
};

type Reply =
  | { tool: string; input: unknown }
  | (() => Promise<{ tool: string; input: unknown }>);

/** A model that answers each turn with the next scripted tool call. */
const scripted = (replies: Reply[]): Model & { calls: number } => {
  const queue = [...replies];
  const model = async (): Promise<ModelReply> => {
    model.calls += 1;
    const entry = queue.shift();
    if (!entry) {
      throw new Error("the script ran out");
    }
    const { tool, input } = typeof entry === "function" ? await entry() : entry;
    return {
      message: {
        role: "assistant",
        content: "",
        tool_calls: [
          {
            id: `call_${model.calls}`,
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
    };
  };
  model.calls = 0;
  return model;
};

/** Durable steps as the engine keeps them: each result cached by name, replayed when asked again. */
const steps = (
  cache = new Map<string, string>()
): StepRunner & {
  cache: Map<string, string>;
  names: string[];
} => {
  const runner = async (
    name: string,
    _kind: string,
    work: () => Promise<string>
  ) => {
    runner.names.push(name);
    const kept = cache.get(name);
    if (kept !== undefined) {
      return kept;
    }
    const result = await work();
    cache.set(name, result);
    return result;
  };
  runner.cache = cache;
  runner.names = [] as string[];
  return runner;
};

const depsFor = (
  id: string,
  sourceId: string,
  model: Model,
  step: StepRunner,
  file: ReaderDeps["file"] = (filing, options) =>
    fileDocument(local.db, filing, options)
): ReaderDeps & { turns: TurnRecord[] } => {
  const turns: TurnRecord[] = [];
  return {
    sessionId: `ses_${id}`,
    step,
    context: () => Promise.resolve(contextOf(id, sourceId)),
    model,
    file,
    record: (turn) => {
      turns.push(turn);
      return Promise.resolve();
    },
    turns,
  };
};

const count = async (table: string) => {
  const row = await local.db.get<{ n: number }>(
    sql`select count(*) as n from ${sql.identifier(table)}`
  );
  return row?.n ?? 0;
};

beforeEach(async () => {
  local = await localD1();
});

afterEach(async () => {
  await local.dispose();
});

const reads = (file: unknown): Reply[] => [
  { tool: "submit_scope", input: { in_scope: true, reason: "a strike" } },
  { tool: "submit_read", input: READ },
  { tool: "submit_file", input: file },
  { tool: "submit_check", input: { verdict: "confirm" } },
];

describe("a reader session as Workflow steps", () => {
  it("reads, files and ends done, one step per turn", async () => {
    await seed("doc-a", "outlet-a");
    const model = scripted(reads(NEW_STORY));
    const step = steps();
    const deps = depsFor("doc-a", "outlet-a", model, step);
    const ending = await runReader(deps);

    expect(ending.status).toBe("done");
    expect(ending.outcome).toMatch(/^filed at clock 1/u);
    expect(ending.receipt?.ids["o1"]).toMatch(/^ev_/u);
    expect(step.names).toEqual([
      "load",
      "turn 1",
      "turn 2",
      "turn 3",
      "turn 4",
      "file",
    ]);
    expect(deps.turns.map((t) => `${t.phase} ${t.outcome}`)).toEqual([
      "scope accepted",
      "read accepted",
      "file accepted",
      "check accepted",
    ]);
    expect(await count("event")).toBe(1);
    expect(await count("feed_entry")).toBe(1);

    // A replay from the cached steps rebuilds the same session without a model call.
    const replayModel = scripted([]);
    const replay = await runReader(
      depsFor("doc-a", "outlet-a", replayModel, steps(step.cache))
    );
    expect(replayModel.calls).toBe(0);
    expect(JSON.stringify(replay.state)).toBe(JSON.stringify(ending.state));
    expect(replay.receipt).toEqual(ending.receipt);
    // The fresh phases set earlier turns aside; the transcript keeps them all.
    expect(ending.state.archive.length).toBeGreaterThan(0);
    expect(ending.state.messages[1]?.role).toBe("user");
  });

  it("ends skipped when the document is out of scope, without filing", async () => {
    await seed("doc-a", "outlet-a");
    const model = scripted([
      { tool: "submit_scope", input: { in_scope: false, reason: "a recipe" } },
    ]);
    const ending = await runReader(
      depsFor("doc-a", "outlet-a", model, steps())
    );
    expect(ending).toMatchObject({ status: "skipped", outcome: "a recipe" });
    expect(await count("change")).toBe(0);
  });

  it("gives the session one more turn when the same happening was filed while it worked", async () => {
    await seed("doc-a", "outlet-a");
    await seed("doc-b", "outlet-b");
    // The first report reads the ledger empty; its filing is held back to land mid-way through the second's.
    let held: Filing | null = null;
    const first = await runReader(
      depsFor(
        "doc-a",
        "outlet-a",
        scripted(reads(NEW_STORY)),
        steps(),
        (filing) => {
          held = filing;
          return Promise.resolve({ receipt: HELD });
        }
      )
    );
    expect(first.status).toBe("done");
    let landed: FilingReceipt | null = null;
    const land = async () => {
      if (!held) {
        throw new Error("nothing held");
      }
      const outcome = await fileDocument(local.db, held);
      if (!("receipt" in outcome)) {
        throw new Error("the held filing did not land");
      }
      landed = outcome.receipt;
    };

    const model = scripted([
      { tool: "submit_scope", input: { in_scope: true, reason: "a strike" } },
      { tool: "submit_read", input: READ },
      // Its candidates are loaded by now, at an empty ledger; the first report lands.
      async () => {
        await land();
        return { tool: "submit_file", input: NEW_STORY };
      },
      { tool: "submit_check", input: { verdict: "confirm" } },
      () => {
        const ids = (landed as FilingReceipt | null)?.ids ?? {};
        return Promise.resolve({
          tool: "submit_check",
          input: {
            verdict: "fix",
            reason: "o1 is the strike already filed from the other report",
            file: {
              occurrences: [
                { key: "o1", decision: "attach", event: ids["o1"] },
              ],
              claims: [
                { key: "c1", decision: "same_as", claim: ids["c1"] },
                { key: "c2", decision: "same_as", claim: ids["c2"] },
              ],
            },
          },
        });
      },
    ]);
    const step = steps();
    const ending = await runReader(depsFor("doc-b", "outlet-b", model, step));

    expect(ending.status).toBe("done");
    expect(step.names).toEqual([
      "load",
      "turn 1",
      "turn 2",
      "turn 3",
      "turn 4",
      "file",
      "turn 5",
      "file 2",
    ]);
    const ids = (landed as FilingReceipt | null)?.ids ?? {};
    expect(ending.receipt?.ids["o1"]).toBe(ids["o1"]);
    expect(ending.receipt?.ids["c1"]).toBe(ids["c1"]);
    expect(await count("event")).toBe(1);
    expect(await count("claim")).toBe(2);
    expect(await count("assertion")).toBe(4);
    const conflictTurn = ending.state.messages.find(
      (m) => m.role === "user" && m.content.startsWith("Before your filing")
    );
    expect(conflictTurn?.content).toContain(ids["o1"]);
  });

  it("gives a conflict up to three turns, then files regardless", async () => {
    await seed("doc-c", "outlet-c");
    const acknowledged: (number | undefined)[] = [];
    const file: ReaderDeps["file"] = (_filing, options) => {
      acknowledged.push(options?.acknowledgedClock);
      return Promise.resolve(
        acknowledged.length <= CONFLICT_TURNS + 1
          ? { conflict: { byOccurrence: {}, clock: acknowledged.length } }
          : { receipt: HELD }
      );
    };
    const confirm = { tool: "submit_check", input: { verdict: "confirm" } };
    const model = scripted([
      ...reads(NEW_STORY),
      ...Array.from({ length: CONFLICT_TURNS }, () => confirm),
    ]);
    const ending = await runReader(
      depsFor("doc-c", "outlet-c", model, steps(), file)
    );
    expect(ending.status).toBe("done");
    expect(acknowledged).toEqual([undefined, 1, 2, 3, Number.MAX_SAFE_INTEGER]);
  });

  it("gives the session one more turn when what it filed against is gone, with the ledger as it is now", async () => {
    await seed("doc-a", "outlet-a");
    await seed("doc-b", "outlet-b");
    const first = await runReader(
      depsFor("doc-a", "outlet-a", scripted(reads(NEW_STORY)), steps())
    );
    const ids = first.receipt?.ids ?? {};
    const attach = {
      // The ledger already holds the document's entities, so each needs a decision.
      entities: ["e1", "e2", "e3"].map((key) => ({
        key,
        decision: "existing",
        ref: ids[key],
      })),
      occurrences: [{ key: "o1", decision: "attach", event: ids["o1"] }],
      claims: [
        { key: "c1", decision: "same_as", claim: ids["c1"] },
        { key: "c2", decision: "same_as", claim: ids["c2"] },
      ],
    };
    const model = scripted([
      { tool: "submit_scope", input: { in_scope: true, reason: "a strike" } },
      { tool: "submit_read", input: READ },
      { tool: "submit_file", input: attach },
      // The owner deletes the event while the second report is in its self-check.
      async () => {
        await local.db.run(
          sql`update event set visibility = 'deleted' where id = ${ids["o1"] ?? ""}`
        );
        return { tool: "submit_check", input: { verdict: "confirm" } };
      },
      {
        tool: "submit_check",
        input: {
          verdict: "fix",
          reason:
            "the event I attached to was deleted; this opens its own story",
          file: {
            occurrences: [
              {
                key: "o1",
                decision: "new_story",
                story_title: "Kestria strikes Aram",
              },
            ],
            claims: [
              { key: "c1", decision: "new" },
              { key: "c2", decision: "new" },
            ],
          },
        },
      },
    ]);
    const step = steps();
    const ending = await runReader(depsFor("doc-b", "outlet-b", model, step));

    expect([ending.status, ending.outcome]).toEqual([
      "done",
      expect.stringMatching(/^filed/u),
    ]);
    expect(step.names.slice(-3)).toEqual(["file", "turn 5", "file 2"]);
    expect(ending.receipt?.ids["o1"]).not.toBe(ids["o1"]);
    const reopened = ending.state.messages.find(
      (m) => m.role === "user" && m.content.startsWith("The ledger writer")
    );
    expect(reopened?.content).toContain(
      `o1: ${ids["o1"]} is no longer in the ledger`
    );
    expect(reopened?.content).toContain("<candidates>");
    const seen = (ending.state.memory as { seen?: string[] }).seen ?? [];
    expect(seen).not.toContain(ids["o1"]);
  });

  it("fails the document when the filing is refused a second time", async () => {
    await seed("doc-a", "outlet-a");
    const model = scripted([
      ...reads(NEW_STORY),
      { tool: "submit_check", input: { verdict: "confirm" } },
    ]);
    const step = steps();
    const ending = await runReader(
      depsFor("doc-a", "outlet-a", model, step, refuse)
    );
    expect(ending).toMatchObject({
      status: "failed",
      outcome:
        "the filing no longer holds: o1: ev_x is no longer in the ledger",
    });
    expect(step.names.slice(-3)).toEqual(["file", "turn 5", "file 2"]);
  });
});
