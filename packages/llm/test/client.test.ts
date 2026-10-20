import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import { extractionSchema } from "@world-ledger/ledger/extraction";
import {
  assessmentSchema,
  linkSchema,
  narrationSchema,
  placementSchema,
  resolutionSchema,
  thesisMatchSchema,
  triageSchema,
} from "@world-ledger/ledger/stages";
import { describe, expect, it, vi } from "vitest";
import { z } from "zod";

import { createLlm } from "../src/client";
import { BATCH_PRICE_SHARE, costOf } from "../src/config";
import { bundleProposalSchema } from "../src/prompts/bundle";
import { LlmRefusalError } from "../src/refusal-error";
import { defineTool } from "../src/tools";

const sse = (events: { event: string; data: unknown }[]): Response =>
  new Response(
    events
      .map((e) => `event: ${e.event}\ndata: ${JSON.stringify(e.data)}\n\n`)
      .join(""),
    { headers: { "content-type": "text/event-stream" } }
  );

const message = (text: string, stopReason: string) =>
  sse([
    {
      event: "message_start",
      data: {
        type: "message_start",
        message: {
          id: "msg_1",
          type: "message",
          role: "assistant",
          model: "claude-haiku-5-5",
          content: [],
          stop_reason: null,
          stop_sequence: null,
          stop_details: null,
          usage: { input_tokens: 1000, output_tokens: 1 },
        },
      },
    },
    {
      event: "content_block_start",
      data: {
        type: "content_block_start",
        index: 0,
        content_block: { type: "text", text: "" },
      },
    },
    {
      event: "content_block_delta",
      data: {
        type: "content_block_delta",
        index: 0,
        delta: { type: "text_delta", text },
      },
    },
    {
      event: "content_block_stop",
      data: { type: "content_block_stop", index: 0 },
    },
    {
      event: "message_delta",
      data: {
        type: "message_delta",
        delta: {
          stop_reason: stopReason,
          stop_sequence: null,
          stop_details:
            stopReason === "refusal"
              ? {
                  type: "refusal",
                  category: "general_harms",
                  explanation: null,
                }
              : null,
        },
        usage: { output_tokens: 200 },
      },
    },
    { event: "message_stop", data: { type: "message_stop" } },
  ]);

const schema = z.object({ answer: z.string() });

describe("structured output schemas", () => {
  it("convert to the structured-output JSON schema subset", () => {
    for (const s of [
      extractionSchema,
      triageSchema,
      resolutionSchema,
      placementSchema(["o1"], ["c1"]),
      linkSchema(["d1/c1"]),
      narrationSchema,
      assessmentSchema,
      thesisMatchSchema,
      bundleProposalSchema,
    ]) {
      expect(() => zodOutputFormat(s)).not.toThrow();
    }
  });
});

const reply = (finish: string, content: string | null) =>
  Response.json({
    choices: [{ message: { content }, finish_reason: finish }],
    usage: { prompt_tokens: 10, completion_tokens: 5 },
  });

describe("createLlm", () => {
  it("parses output and records cost", async () => {
    const record = vi.fn(async () => {});
    vi.stubGlobal(
      "fetch",
      vi.fn(() => Promise.resolve(message('{"answer":"yes"}', "end_turn")))
    );
    const llm = createLlm({ apiKey: "test", record });
    const output = await llm.run({
      stage: "triage",
      promptVersion: "t",
      system: "s",
      prompt: "p",
      schema,
    });
    expect(output).toEqual({ answer: "yes" });
    expect(record).toHaveBeenCalledWith(
      expect.objectContaining({
        stage: "triage",
        inputTokens: 1000,
        outputTokens: 200,
        error: null,
      })
    );
    vi.unstubAllGlobals();
  });

  it("retries a truncated answer once at lower effort", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(message("", "max_tokens"))
      .mockResolvedValueOnce(message('{"answer":"ok"}', "end_turn"));
    vi.stubGlobal("fetch", fetchMock);
    const llm = createLlm({ apiKey: "test" });
    await expect(
      llm.run({
        stage: "extract",
        promptVersion: "t",
        system: "s",
        prompt: "p",
        schema,
        effort: "medium",
      })
    ).resolves.toEqual({ answer: "ok" });
    const second = JSON.parse(fetchMock.mock.calls[1]?.[1]?.body as string);
    expect(second.output_config.effort).toBe("low");
    vi.unstubAllGlobals();
  });

  it("records each HTTP attempt with its gateway log, retries included", async () => {
    const record = vi.fn(async () => {});
    const answer = message('{"answer":"yes"}', "end_turn");
    answer.headers.set("cf-aig-log-id", "log_2");
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        Response.json(
          { type: "error", error: { type: "overloaded_error" } },
          {
            status: 529,
            headers: { "cf-aig-log-id": "log_1", "retry-after-ms": "1" },
          }
        )
      )
      .mockResolvedValueOnce(answer);
    vi.stubGlobal("fetch", fetchMock);
    const llm = createLlm({ apiKey: "test", record });
    await llm.run({
      stage: "triage",
      promptVersion: "t",
      system: "s",
      prompt: "p",
      schema,
    });
    expect(record).toHaveBeenCalledWith(
      expect.objectContaining({
        attempts: [
          expect.objectContaining({ status: 529, logId: "log_1" }),
          expect.objectContaining({ status: 200, logId: "log_2" }),
        ],
      })
    );
    // The marker that ties requests to their call never leaves the Worker.
    const sent = new Headers(fetchMock.mock.calls[0]?.[1]?.headers);
    expect(sent.has("x-ledger-call")).toBe(false);
    vi.unstubAllGlobals();
  });

  it("runs a version's OpenRouter pick, fitted to the efforts it takes", async () => {
    const record = vi.fn(async () => {});
    const fetchMock = vi.fn(() =>
      Promise.resolve(
        Response.json({
          choices: [
            {
              message: { content: '{"answer":"yes"}' },
              finish_reason: "stop",
            },
          ],
          usage: {
            prompt_tokens: 1200,
            completion_tokens: 80,
            cost: 0,
            prompt_tokens_details: { cached_tokens: 200 },
          },
        })
      )
    );
    vi.stubGlobal("fetch", fetchMock);
    const llm = createLlm({
      apiKey: "test",
      openRouter: { apiKey: "or", baseURL: "https://gw/openrouter" },
      profile: () =>
        Promise.resolve({
          all: {
            provider: "openrouter",
            model: "qwen/qwen3:free",
            effort: null,
            efforts: ["low", "high"],
            price: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
          },
          stages: {
            gate: {
              provider: "openrouter",
              model: "plain/model",
              effort: null,
              efforts: [],
              output: "json",
              price: null,
            },
          },
        }),
      record,
    });
    const request = { promptVersion: "t", system: "s", prompt: "p", schema };
    await llm.run({ ...request, stage: "extract" });
    await llm.run({ ...request, stage: "gate" });
    const [url, init] = fetchMock.mock.calls[0] as unknown as [
      string,
      RequestInit,
    ];
    expect(url).toBe("https://gw/openrouter/v1/chat/completions");
    const first = JSON.parse(init.body as string);
    expect(first.model).toBe("qwen/qwen3:free");
    // Extract asks for medium; the model takes low and high, so it gets low.
    expect(first.reasoning).toEqual({ effort: "low" });
    // Free models get room to think: output costs nothing, a retry costs a request.
    expect(first.max_tokens).toBe(64_000);
    expect(first.response_format.json_schema.strict).toBe(true);
    const [, gateInit] = fetchMock.mock.calls[1] as unknown as [
      string,
      RequestInit,
    ];
    const gate = JSON.parse(gateInit.body as string);
    expect(gate.model).toBe("plain/model");
    expect(gate.reasoning).toBeUndefined();
    // Without an enforced schema, JSON mode carries the schema in the instructions.
    expect(gate.response_format).toEqual({ type: "json_object" });
    expect(gate.messages[0].content).toContain('"answer"');
    expect(record).toHaveBeenCalledWith(
      expect.objectContaining({
        stage: "extract",
        model: "qwen/qwen3:free",
        effort: "low",
        inputTokens: 1000,
        cacheReadTokens: 200,
        costUsd: 0,
      })
    );
    expect(record).toHaveBeenCalledWith(
      expect.objectContaining({ stage: "gate", effort: null })
    );
    vi.unstubAllGlobals();
  });

  it("retries at lower effort when an OpenRouter provider stops mid-answer", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(reply("error", null))
      .mockResolvedValueOnce(reply("stop", '{"answer":"ok"}'));
    vi.stubGlobal("fetch", fetchMock);
    const llm = createLlm({
      apiKey: "test",
      openRouter: { apiKey: "or", baseURL: "https://gw/openrouter" },
      profile: () =>
        Promise.resolve({
          all: {
            provider: "openrouter",
            model: "m:free",
            effort: "high",
            efforts: ["low", "medium", "high"],
            price: null,
          },
        }),
    });
    await expect(
      llm.run({
        stage: "extract",
        promptVersion: "t",
        system: "s",
        prompt: "p",
        schema,
      })
    ).resolves.toEqual({ answer: "ok" });
    const second = JSON.parse(fetchMock.mock.calls[1]?.[1]?.body as string);
    expect(second.reasoning).toEqual({ effort: "medium" });
    vi.unstubAllGlobals();
  });

  it("answers a model's tool calls and lets the last round only answer", async () => {
    const toolCall = {
      id: "call_1",
      type: "function",
      function: { name: "search", arguments: '{"query":"Aram"}' },
    };
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        Response.json({
          choices: [
            {
              message: {
                content: "",
                tool_calls: [toolCall],
                reasoning_details: [{ type: "reasoning.text", text: "look" }],
              },
              finish_reason: "tool_calls",
            },
          ],
          usage: { prompt_tokens: 10, completion_tokens: 5 },
        })
      )
      .mockResolvedValueOnce(reply("stop", '{"answer":"found"}'));
    vi.stubGlobal("fetch", fetchMock);
    const record = vi.fn(async () => {});
    const llm = createLlm({
      apiKey: "test",
      openRouter: { apiKey: "or", baseURL: "https://gw/openrouter" },
      profile: () =>
        Promise.resolve({
          all: {
            provider: "openrouter",
            model: "m:free",
            effort: null,
            output: "json",
            price: null,
          },
        }),
      record,
    });
    const searched: unknown[] = [];
    const search = defineTool({
      name: "search",
      description: "Search the ledger",
      schema: z.object({ query: z.string() }),
      run: (input) => {
        searched.push(input);
        return Promise.resolve("evt_1: Strike on Aram");
      },
    });
    await expect(
      llm.run({
        stage: "place",
        promptVersion: "t",
        system: "s",
        prompt: "p",
        schema,
        tools: [search],
        toolRounds: 1,
      })
    ).resolves.toEqual({ answer: "found" });
    expect(searched).toEqual([{ query: "Aram" }]);
    const first = JSON.parse(fetchMock.mock.calls[0]?.[1]?.body as string);
    expect(first.tools[0].function.name).toBe("search");
    // Free endpoints reject a tool_choice of "none"; none is sent, and the last round is told.
    expect(first.tool_choice).toBeUndefined();
    const second = JSON.parse(fetchMock.mock.calls[1]?.[1]?.body as string);
    expect(second.tool_choice).toBeUndefined();
    expect(second.messages.at(-1).content).toContain("Answer now");
    expect(second.messages.slice(2, -1)).toEqual([
      {
        role: "assistant",
        content: "",
        tool_calls: [toolCall],
        reasoning_details: [{ type: "reasoning.text", text: "look" }],
      },
      {
        role: "tool",
        tool_call_id: "call_1",
        content: "evt_1: Strike on Aram",
      },
    ]);
    // Each round is a request of its own, recorded as one.
    expect(record).toHaveBeenCalledTimes(2);
    vi.unstubAllGlobals();
  });

  it("reads an answer fenced as markdown", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(() =>
        Promise.resolve(reply("stop", '```json\n{"answer":"fenced"}\n```'))
      )
    );
    const llm = createLlm({
      apiKey: "test",
      openRouter: { apiKey: "or", baseURL: "https://gw/openrouter" },
      profile: () =>
        Promise.resolve({
          all: {
            provider: "openrouter",
            model: "m",
            effort: null,
            price: null,
          },
        }),
    });
    await expect(
      llm.run({
        stage: "place",
        promptVersion: "t",
        system: "s",
        prompt: "p",
        schema,
      })
    ).resolves.toEqual({ answer: "fenced" });
    vi.unstubAllGlobals();
  });

  it("resends a malformed answer once when only the prompt holds the schema", async () => {
    const run = async (output: "schema" | "json") => {
      const fetchMock = vi
        .fn()
        .mockResolvedValueOnce(reply("stop", '{"answer":"slip}'))
        .mockResolvedValueOnce(reply("stop", '{"answer":"whole"}'));
      vi.stubGlobal("fetch", fetchMock);
      const llm = createLlm({
        apiKey: "test",
        openRouter: { apiKey: "or", baseURL: "https://gw/openrouter" },
        profile: () =>
          Promise.resolve({
            all: {
              provider: "openrouter",
              model: "m",
              effort: null,
              output,
              price: null,
            },
          }),
      });
      const result = await llm
        .run({
          stage: "assess",
          promptVersion: "t",
          system: "s",
          prompt: "p",
          schema,
        })
        .catch((error: unknown) => error);
      vi.unstubAllGlobals();
      return { result, calls: fetchMock.mock.calls.length };
    };
    await expect(run("json")).resolves.toEqual({
      result: { answer: "whole" },
      calls: 2,
    });
    const enforced = await run("schema");
    expect(enforced.calls).toBe(1);
    expect(enforced.result).toBeInstanceOf(Error);
  });

  it("offers no tools to a model that takes none", async () => {
    const fetchMock = vi.fn(() =>
      Promise.resolve(reply("stop", '{"answer":"ok"}'))
    );
    vi.stubGlobal("fetch", fetchMock);
    const llm = createLlm({
      apiKey: "test",
      openRouter: { apiKey: "or", baseURL: "https://gw/openrouter" },
      profile: () =>
        Promise.resolve({
          all: {
            provider: "openrouter",
            model: "plain",
            effort: null,
            tools: false,
            price: null,
          },
        }),
    });
    await llm.run({
      stage: "resolve",
      promptVersion: "t",
      system: "s",
      prompt: "p",
      schema,
      tools: [
        defineTool({
          name: "search",
          description: "Search",
          schema: z.object({ query: z.string() }),
          run: () => Promise.resolve(""),
        }),
      ],
    });
    const body = JSON.parse(fetchMock.mock.calls[0]?.[1]?.body as string);
    expect(body.tools).toBeUndefined();
    vi.unstubAllGlobals();
  });

  it("surfaces refusals without a second call", async () => {
    const fetchMock = vi.fn(() => Promise.resolve(message("", "refusal")));
    vi.stubGlobal("fetch", fetchMock);
    const llm = createLlm({ apiKey: "test" });
    await expect(
      llm.run({
        stage: "triage",
        promptVersion: "t",
        system: "s",
        prompt: "p",
        schema,
      })
    ).rejects.toBeInstanceOf(LlmRefusalError);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    vi.unstubAllGlobals();
  });
});

const batchMessage = (text: string, stopReason: string) => ({
  id: "msg_b",
  type: "message",
  role: "assistant",
  model: "claude-haiku-5-5",
  content: [{ type: "text", text }],
  stop_reason: stopReason,
  stop_sequence: null,
  usage: { input_tokens: 1000, output_tokens: 200 },
});

const BATCH_URL = "https://api.anthropic.com/v1/messages/batches";

const batchApi = (lines: unknown[]) =>
  vi.fn((url: string, init?: RequestInit) => {
    if (url === BATCH_URL && init?.method === "POST") {
      return Promise.resolve(
        Response.json({ id: "batch_1", processing_status: "in_progress" })
      );
    }
    if (url === `${BATCH_URL}/batch_1`) {
      return Promise.resolve(
        Response.json({
          id: "batch_1",
          processing_status: "ended",
          results_url: `${BATCH_URL}/batch_1/results`,
        })
      );
    }
    return Promise.resolve(
      new Response(lines.map((line) => JSON.stringify(line)).join("\n"))
    );
  });

describe("message batches", () => {
  it("leave out prompts that are too long", async () => {
    const fetchMock = batchApi([]);
    vi.stubGlobal("fetch", fetchMock);
    const llm = createLlm({ apiKey: "test" });
    const request = {
      stage: "triage" as const,
      promptVersion: "t",
      system: "s",
      schema,
    };
    const submitted = await llm.submitBatch([
      { ...request, prompt: "p", customId: "doc_a" },
      { ...request, prompt: "x".repeat(200_000), customId: "doc_b" },
    ]);
    expect(submitted.batchId).toBe("batch_1");
    expect(submitted.rejected).toEqual(["doc_b"]);
    const body = JSON.parse(fetchMock.mock.calls[0]?.[1]?.body as string);
    expect(
      body.requests.map((r: { custom_id: string }) => r.custom_id)
    ).toEqual(["doc_a"]);
    vi.unstubAllGlobals();
  });

  it("read each result and record it at the batch price", async () => {
    vi.stubGlobal(
      "fetch",
      batchApi([
        {
          custom_id: "doc_a",
          result: {
            type: "succeeded",
            message: batchMessage('{"answer":"yes"}', "end_turn"),
          },
        },
        {
          custom_id: "doc_b",
          result: { type: "succeeded", message: batchMessage("", "refusal") },
        },
        {
          custom_id: "doc_c",
          result: {
            type: "errored",
            error: { type: "error", error: { type: "overloaded_error" } },
          },
        },
      ])
    );
    const record = vi.fn(async () => {});
    const llm = createLlm({ apiKey: "test", record });
    const sent = { effort: "low" as const, inputHash: "h" };
    const outcomes = await llm.collectBatch(
      { stage: "triage", promptVersion: "t", schema },
      {
        batchId: "batch_1",
        submittedAt: Date.now(),
        sent: { doc_a: sent, doc_b: sent, doc_c: sent, doc_d: sent },
        rejected: [],
      }
    );
    expect(outcomes.get("doc_a")).toEqual({
      ok: true,
      data: { answer: "yes" },
    });
    expect(outcomes.get("doc_b")).toMatchObject({ ok: false, final: true });
    expect(outcomes.get("doc_c")).toMatchObject({ ok: false, final: false });
    expect(outcomes.get("doc_d")).toMatchObject({ ok: false, final: false });
    expect(record).toHaveBeenCalledTimes(2);
    const [first] = record.mock.calls[0] as unknown as [
      { costUsd: number; batch: boolean },
    ];
    expect(first.batch).toBe(true);
    expect(first.costUsd).toBeCloseTo(
      costOf("claude-haiku-5-5", {
        inputTokens: 1000,
        outputTokens: 200,
        cacheReadTokens: 0,
        cacheWriteTokens: 0,
      }) * BATCH_PRICE_SHARE
    );
    expect(await llm.batchEnded("batch_1")).toBe(true);
    vi.unstubAllGlobals();
  });
});
