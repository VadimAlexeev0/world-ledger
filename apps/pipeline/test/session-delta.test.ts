import type { Message } from "@world-ledger/agents/harness/model";
import { newSession } from "@world-ledger/agents/harness/session";
import type { SessionState } from "@world-ledger/agents/harness/session";
import { describe, expect, it } from "vitest";

import { applySessionDelta, sessionDelta } from "../src/reader/session-delta";

const user = (content: string): Message => ({ role: "user", content });
const reply = (content: string): Message => ({ role: "assistant", content });

const before: SessionState = {
  ...newSession("ses_1"),
  messages: [
    { role: "system", content: "rules" },
    user("opening"),
    user("phase 2"),
    reply("read"),
  ],
  memory: { roster: ["ent_a"], readRaw: { claims: [] } },
  results: { scope: { in_scope: true } },
  phase: 2,
  turns: 2,
};

const roundTrip = (after: SessionState) => {
  const delta = sessionDelta(before, after);
  const rebuilt = applySessionDelta(
    before,
    // oxlint-disable-next-line unicorn/prefer-structured-clone -- a step's output is JSON text, so the delta must survive JSON
    JSON.parse(JSON.stringify(delta)) as typeof delta
  );
  expect(rebuilt).toEqual(after);
  return delta;
};

describe("session deltas", () => {
  it("carry only the messages a turn appended and what changed", () => {
    const delta = roundTrip({
      ...before,
      messages: [...before.messages, user("accepted"), reply("more")],
      memory: { ...before.memory, candidates: { clock: 3 } },
      turns: 3,
    });
    expect(delta.kept).toBe(4);
    expect(delta.added).toHaveLength(2);
    expect(delta.archived).toBe(0);
    expect(Object.keys(delta.memory)).toEqual(["candidates"]);
    expect(delta.results).toEqual({});
  });

  it("move a fresh phase's earlier turns to the archive by count", () => {
    const delta = roundTrip({
      ...before,
      messages: [
        ...before.messages.slice(0, 2),
        user("phase 3"),
        reply("file"),
      ],
      archive: before.messages.slice(2),
      results: { ...before.results, read: { claims: 2 } },
      phase: 3,
    });
    expect(delta.kept).toBe(2);
    expect(delta.archived).toBe(2);
    expect(delta.results).toEqual({ read: { claims: 2 } });
  });

  it("carry archived messages whole when they are not the ones set aside, and removed memory", () => {
    const { readRaw: _dropped, ...memory } = before.memory;
    const delta = roundTrip({
      ...before,
      messages: [...before.messages, reply("next")],
      archive: [user("from elsewhere")],
      memory,
    });
    expect(delta.archived).toEqual([user("from elsewhere")]);
    expect(delta.memoryRemoved).toEqual(["readRaw"]);
  });
});
