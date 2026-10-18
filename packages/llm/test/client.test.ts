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
import { bundleProposalSchema } from "../src/prompts/bundle";
import { LlmRefusalError } from "../src/refusal-error";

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
