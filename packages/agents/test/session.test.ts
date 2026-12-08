import { describe, expect, it } from "vitest";
import { z } from "zod";

import { withChoices } from "../src/harness/model";
import type {
  Message,
  Model,
  ModelReply,
  ModelRequest,
} from "../src/harness/model";
import { RefusalError } from "../src/harness/refusal-error";
import { runSession } from "../src/harness/session";
import type { AgentSpec, TurnRecord } from "../src/harness/session";
import { readTool, submitTool } from "../src/harness/tools";

interface Ctx {
  lookups: string[];
}

const usage = {
  inputTokens: 10,
  cachedTokens: 0,
  outputTokens: 5,
  reasoningTokens: 2,
  costUsd: 0.001,
};

const call = (name: string, args: unknown, id = name): ModelReply => ({
  message: {
    role: "assistant",
    content: "",
    tool_calls: [
      {
        id,
        type: "function",
        function: { name, arguments: JSON.stringify(args) },
      },
    ],
  },
  finish: "tool_calls",
  usage,
  provider: "Meta",
  latencyMs: 5,
});

const text = (content: string, finish = "stop"): ModelReply => ({
  message: { role: "assistant", content },
  finish,
  usage,
  provider: "Meta",
  latencyMs: 5,
});

/** A model that answers from a script and keeps every request it saw. */
const scripted = (
  replies: (ModelReply | Error)[]
): Model & { requests: ModelRequest[] } => {
  const requests: ModelRequest[] = [];
  const model = (request: ModelRequest) => {
    requests.push(structuredClone(request));
    const next = replies.shift();
    if (!next) {
      throw new Error("script ran out");
    }
    if (next instanceof Error) {
      return Promise.reject(next);
    }
    return Promise.resolve(next);
  };
  return Object.assign(model, { requests });
};

const spec: AgentSpec<Ctx> = {
  agent: "reader",
  system: "You read documents.",
  opening: () => Promise.resolve("<document>Text</document>"),
  maxTurns: 8,
  maxRejections: 2,
  phases: [
    {
      name: "scope",
      tier: "quick",
      enter: () => Promise.resolve("Is it in scope?"),
      submit: submitTool({
        name: "submit_scope",
        description: "In scope or not.",
        schema: z.object({ inScope: z.boolean(), reason: z.string() }),
        check: (input) =>
          Promise.resolve(
            input.inScope
              ? { ok: true, result: input }
              : {
                  ok: true,
                  result: input,
                  stop: { status: "skipped", outcome: input.reason },
                }
          ),
      }),
    },
    {
      name: "read",
      tier: "work",
      enter: (_ctx, results) =>
        Promise.resolve(
          `Scope said: ${JSON.stringify(results.scope)}. Read it.`
        ),
      read: [
        readTool({
          name: "lookup",
          description: "Look up a name.",
          schema: z.object({ name: z.string() }),
          run: (input, ctx: Ctx) => {
            ctx.lookups.push(input.name);
            return Promise.resolve(`${input.name} is ent_1`);
          },
        }),
      ],
      submit: submitTool({
        name: "submit_read",
        description: "What the document says.",
        schema: z.object({ claims: z.array(z.string()) }),
        check: (input) =>
          Promise.resolve(
            input.claims.length > 0
              ? { ok: true, result: input.claims }
              : { ok: false, errors: ["claims: give at least one claim"] }
          ),
      }),
    },
  ],
};

const run = async (replies: (ModelReply | Error)[]) => {
  const model = scripted(replies);
  const turns: TurnRecord[] = [];
  const ctx: Ctx = { lookups: [] };
  const state = await runSession(spec, ctx, model, (turn) => {
    turns.push(turn);
  });
  return { state, turns, model, ctx };
};

const lastUser = (messages: Message[]) =>
  messages.findLast((m) => m.role === "user")?.content;

describe("runSession", () => {
  it("runs phases in order, answering reads and accepting submissions", async () => {
    const { state, turns, model, ctx } = await run([
      call("submit_scope", { inScope: true, reason: "conflict" }),
      call("lookup", { name: "TPLF" }),
      call("submit_read", { claims: ["1,511 soldiers killed"] }),
    ]);
    expect(state.status).toBe("done");
    expect(state.results.read).toEqual(["1,511 soldiers killed"]);
    expect(ctx.lookups).toEqual(["TPLF"]);
    expect(turns.map((t) => [t.phase, t.outcome])).toEqual([
      ["scope", "accepted"],
      ["read", "read"],
      ["read", "accepted"],
    ]);
    // The work tier's model and effort for the read phase, the quick one before it.
    expect(model.requests.map((r) => r.effort)).toEqual([
      "low",
      "high",
      "high",
    ]);
    // The conversation only grows, so the prefix stays cached.
    const [first, second] = model.requests;
    expect(second?.messages.slice(0, first?.messages.length)).toEqual(
      first?.messages
    );
    expect(state.usage.costUsd).toBeCloseTo(0.003);
  });

  it("returns precise errors and accepts the fixed submission", async () => {
    const { state, turns, model } = await run([
      call("submit_scope", { inScope: true, reason: "x" }),
      call("submit_read", { claims: [] }),
      call("submit_read", { claims: ["a claim"] }),
    ]);
    expect(state.status).toBe("done");
    expect(turns[1]).toMatchObject({
      outcome: "rejected",
      errors: ["claims: give at least one claim"],
    });
    const answer = model.requests[2]?.messages.at(-1);
    expect(answer).toMatchObject({ role: "tool" });
    expect(answer?.content).toContain("- claims: give at least one claim");
  });

  it("reports schema failures by path", async () => {
    const { turns } = await run([
      call("submit_scope", { inScope: "yes" }),
      call("submit_scope", { inScope: true, reason: "x" }),
      call("submit_read", { claims: ["c"] }),
    ]);
    expect(turns[0]?.errors.join(" ")).toContain("inScope");
    expect(turns[0]?.errors.join(" ")).toContain("reason");
  });

  it("reports what is wrong inside an array sent as a JSON string", async () => {
    const { turns } = await run([
      call("submit_scope", { inScope: true, reason: "x" }),
      // Parses (the stray brace is dropped), but holds a number where a claim belongs.
      call("submit_read", { claims: '["a", 2]}' }),
      call("submit_read", { claims: '["a", "b"] crux ]' }),
      call("submit_read", { claims: '["a", "b"]}' }),
    ]);
    expect(turns[1]?.errors.join(" ")).toContain("claims[1]");
    expect(turns[1]?.errors.join(" ")).not.toContain("received string");
    expect(turns[2]?.errors.join(" ")).toContain(
      "claims was sent as a string of JSON that does not parse"
    );
    expect(turns[3]?.outcome).toBe("accepted");
  });

  it("lifts the rest of a submission out of a field it spilled into", async () => {
    const { turns } = await run([
      call("submit_scope", { inScope: true, reason: "x" }),
      // GLM-5.3 Flash's form: one field's string carries the other fields and the closing brace.
      call("submit_read", { claims: '["a", "b"], "note": "spilled"}' }),
    ]);
    expect(turns[1]?.outcome).toBe("accepted");
  });

  it("opens a submission sent inside a lone wrapper object", async () => {
    const { turns } = await run([
      call("submit_scope", { inScope: true, reason: "x" }),
      // DeepSeek V4.1 Flash's form (8 Dec 2026): the whole submission one level down.
      call("submit_read", { arguments: { claims: ["a"] } }),
    ]);
    expect(turns[1]?.outcome).toBe("accepted");
  });

  it("opens a wrapper sent as JSON text", async () => {
    const { turns } = await run([
      call("submit_scope", { inScope: true, reason: "x" }),
      call("submit_read", { input: '{"claims": ["b"]}' }),
    ]);
    expect(turns[1]?.outcome).toBe("accepted");
  });

  it("stops early when a phase says so", async () => {
    const { state } = await run([
      call("submit_scope", { inScope: false, reason: "sport" }),
    ]);
    expect(state).toMatchObject({ status: "skipped", outcome: "sport" });
  });

  it("nudges a model that answers in text", async () => {
    const { state, model } = await run([
      text("I think it is in scope."),
      call("submit_scope", { inScope: true, reason: "x" }),
      call("submit_read", { claims: ["c"] }),
    ]);
    expect(state.status).toBe("done");
    expect(lastUser(model.requests[1]?.messages ?? [])).toContain(
      "Call submit_scope"
    );
  });

  it("asks for smaller parts when an answer is cut off, without lowering effort", async () => {
    const { state, model, turns } = await run([
      call("submit_scope", { inScope: true, reason: "x" }),
      text("", "length"),
      call("submit_read", { claims: ["c"] }),
    ]);
    expect(state.status).toBe("done");
    expect(turns[1]?.outcome).toBe("truncated");
    expect(model.requests.map((r) => r.effort)).toEqual([
      "low",
      "high",
      "high",
    ]);
    expect(lastUser(model.requests[2]?.messages ?? [])).toContain("cut off");
    // The cut-off answer is not kept.
    expect(
      model.requests[2]?.messages.some(
        (m) => m.role === "assistant" && m.content === "" && !m.tool_calls
      )
    ).toBe(false);
  });

  it("keeps parts and stays in the phase until the last", async () => {
    const parts: string[][] = [];
    const partSpec: AgentSpec<Ctx> = {
      ...spec,
      phases: [
        {
          name: "read",
          tier: "work",
          enter: () => Promise.resolve("Read it in parts."),
          submit: submitTool({
            name: "submit_read",
            description: "A part.",
            schema: z.object({
              claims: z.array(z.string()),
              done: z.boolean(),
            }),
            check: (input) => {
              parts.push(input.claims);
              const all = parts.flat();
              return Promise.resolve(
                input.done
                  ? { ok: true, result: all }
                  : { ok: true, result: null, more: true, note: "Next part." }
              );
            },
          }),
        },
      ],
    };
    const model = scripted([
      call("submit_read", { claims: ["a"], done: false }),
      call("submit_read", { claims: ["b"], done: true }),
    ]);
    const state = await runSession(partSpec, { lookups: [] }, model);
    expect(state.status).toBe("done");
    expect(state.results.read).toEqual(["a", "b"]);
    expect(model.requests[1]?.messages.at(-1)?.content).toBe(
      "Accepted. Next part."
    );
  });

  it("gives up after too many rejections", async () => {
    const { state } = await run([
      call("submit_scope", { inScope: true, reason: "x" }),
      call("submit_read", { claims: [] }),
      call("submit_read", { claims: [] }),
      call("submit_read", { claims: [] }),
    ]);
    expect(state.status).toBe("failed");
    expect(state.outcome).toContain("read rejected 3 times");
  });

  it("ends failed on a refusal", async () => {
    const { state } = await run([new RefusalError("declined")]);
    expect(state).toMatchObject({
      status: "failed",
      outcome: "refused: declined",
    });
  });
});

describe("the owner's model for a job", () => {
  it("moves only the job it names, and the turns record the model that ran", async () => {
    const model = scripted([
      call("submit_scope", { inScope: true, reason: "conflict" }),
      call("submit_read", { claims: ["1,511 soldiers killed"] }),
    ]);
    const turns: TurnRecord[] = [];
    await runSession(
      spec,
      { lookups: [] },
      withChoices(model, {
        "reader.read": {
          provider: "openrouter",
          model: "meta/muse-spark-1.3-contributor",
          effort: "high",
        },
      }),
      (turn) => {
        turns.push(turn);
      }
    );
    // The scope job keeps its tier's default.
    expect(model.requests.map((r) => [r.provider, r.model, r.effort])).toEqual([
      ["commandcode", "deepseek/deepseek-v4.1-flash", "low"],
      ["openrouter", "meta/muse-spark-1.3-contributor", "high"],
    ]);
    expect(turns.map((t) => t.model)).toEqual([
      "deepseek/deepseek-v4.1-flash",
      "meta/muse-spark-1.3-contributor",
    ]);
  });
});

describe("fresh phases", () => {
  it("start from the opening, offer every tool throughout, and archive what came before", async () => {
    const freshSpec: AgentSpec<Ctx> = {
      ...spec,
      phases: spec.phases.map((p) =>
        p.name === "read" ? { ...p, fresh: true } : p
      ),
    };
    const model = scripted([
      call("submit_scope", { inScope: true, reason: "news" }),
      call("submit_read", { claims: ["a"] }),
    ]);
    const state = await runSession(freshSpec, { lookups: [] }, model);
    expect(state.status).toBe("done");
    const [scope, read] = model.requests;
    expect(read?.messages.map((m) => m.role)).toEqual([
      "system",
      "user",
      "user",
    ]);
    expect(read?.tools.map((t) => t.function.name)).toEqual(
      scope?.tools.map((t) => t.function.name)
    );
    expect(state.archive.map((m) => m.role)).toEqual([
      "user",
      "assistant",
      "tool",
    ]);
  });
});

describe("forSending", () => {
  it("sends reasoning back only within the exchange in progress", async () => {
    const { forSending } = await import("../src/harness/session");
    const messages: Message[] = [
      { role: "user", content: "phase 1" },
      { role: "assistant", content: "", reasoning_details: ["old"] },
      { role: "user", content: "phase 2" },
      { role: "assistant", content: "", reasoning_details: ["current"] },
      { role: "tool", tool_call_id: "x", content: "Accepted." },
    ];
    const sent = forSending(messages);
    expect(sent[1]).not.toHaveProperty("reasoning_details");
    expect(sent[3]).toHaveProperty("reasoning_details", ["current"]);
  });
});
