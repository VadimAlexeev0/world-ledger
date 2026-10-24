import { describe, expect, it } from "vitest";

import { createCommandCodeModel } from "../src/commandcode";
import type { ModelRequest } from "../src/model";
import { profiles } from "../src/tiers";

// Command Code's provider API: an OpenAI-shaped body without OpenRouter's fields, reasoning sent
// back as DeepSeek names it, and each turn priced by code at the hour's rate.

const FLASH = "deepseek/deepseek-v4.1-flash";

const request = (over: Partial<ModelRequest> = {}): ModelRequest => ({
  provider: "commandcode",
  model: FLASH,
  effort: "high",
  maxTokens: 1000,
  messages: [
    { role: "system", content: "You read documents." },
    { role: "user", content: "Read it." },
    {
      role: "assistant",
      content: "",
      tool_calls: [
        {
          id: "t1",
          type: "function",
          function: { name: "lookup", arguments: "{}" },
        },
      ],
      reasoning_details: "I should look it up.",
    },
    { role: "tool", tool_call_id: "t1", content: "ent_1" },
  ],
  tools: [],
  sessionId: "ses_1",
  ...over,
});

const answer = (
  usage: Record<string, unknown>,
  status = 200
): (() => Response) => {
  const body =
    status === 200
      ? {
          choices: [
            {
              message: { content: "Done", reasoning_content: "Thinking." },
              finish_reason: "stop",
            },
          ],
          usage,
        }
      : { error: { message: "slow down", type: "rate_limit_error" } };
  return () => Response.json(body, { status });
};

const client = (replies: (() => Response)[], at: string) => {
  const sent: { url: string; body: Record<string, unknown> }[] = [];
  const model = createCommandCodeModel({
    apiKey: "cc-key",
    baseURL: "https://gateway.example/custom-commandcode",
    now: () => new Date(at),
    fetch: (url, init) => {
      sent.push({
        url: String(url),
        body: JSON.parse(String(init?.body)) as Record<string, unknown>,
      });
      const next = replies.shift();
      if (!next) {
        throw new Error("no reply scripted");
      }
      return Promise.resolve(next());
    },
  });
  return { model, sent };
};

const USAGE = {
  prompt_tokens: 1_000_000,
  completion_tokens: 100_000,
  prompt_tokens_details: { cached_tokens: 800_000 },
  completion_tokens_details: { reasoning_tokens: 40_000 },
};

describe("Command Code", () => {
  it("sends an OpenAI body with the effort and its reasoning back, and prices the turn", async () => {
    // A Saturday: off-peak all day.
    const { model, sent } = client([answer(USAGE)], "2026-10-24T08:00:00Z");
    const reply = await model(request());
    const [first] = sent;
    expect(first?.url).toBe(
      "https://gateway.example/custom-commandcode/v1/chat/completions"
    );
    expect(first?.body).toMatchObject({
      model: FLASH,
      reasoning_effort: "high",
      max_tokens: 1000,
    });
    expect(first?.body).not.toHaveProperty("provider");
    expect(first?.body).not.toHaveProperty("session_id");
    const messages = first?.body.messages as Record<string, unknown>[];
    expect(messages[2]).toEqual({
      role: "assistant",
      content: "",
      tool_calls: [
        {
          id: "t1",
          type: "function",
          function: { name: "lookup", arguments: "{}" },
        },
      ],
      reasoning_content: "I should look it up.",
    });
    expect(reply.message.reasoning_details).toBe("Thinking.");
    expect(reply.usage).toMatchObject({
      inputTokens: 200_000,
      cachedTokens: 800_000,
      outputTokens: 100_000,
      reasoningTokens: 40_000,
    });
    // 0.2M × $0.15 + 0.8M × $0.003 + 0.1M × $0.60.
    expect(reply.usage.costUsd).toBeCloseTo(0.0924);
  });

  it("keeps reasoning that came in OpenRouter's form, and sends it back in both", async () => {
    const details = [{ type: "reasoning.text", text: "Spain borders France." }];
    const { model, sent } = client(
      [
        () =>
          Response.json({
            choices: [
              {
                message: {
                  content: "",
                  reasoning: "Spain borders France.",
                  reasoning_details: details,
                },
                finish_reason: "stop",
              },
            ],
            usage: USAGE,
          }),
        answer(USAGE),
      ],
      "2026-10-24T08:00:00Z"
    );
    const reply = await model(request());
    expect(reply.message.reasoning_details).toEqual(details);
    await model(request({ messages: [reply.message] }));
    const [sentBack] = (sent[1]?.body.messages ?? []) as Record<
      string,
      unknown
    >[];
    expect(sentBack).toMatchObject({
      reasoning_details: details,
      reasoning_content: "Spain borders France.",
    });
  });

  it("charges double at a weekday's peak, and reads DeepSeek's cache count", async () => {
    const { model } = client(
      [
        answer({
          prompt_tokens: 1_000_000,
          completion_tokens: 100_000,
          prompt_cache_hit_tokens: 800_000,
        }),
      ],
      "2026-10-22T07:30:00Z"
    );
    const reply = await model(request());
    expect(reply.usage.cachedTokens).toBe(800_000);
    expect(reply.usage.costUsd).toBeCloseTo(0.1848);
  });

  it("tries a rate-limited call again", async () => {
    const { model, sent } = client(
      [answer({}, 429), answer(USAGE)],
      "2026-10-24T08:00:00Z"
    );
    await expect(model(request())).resolves.toMatchObject({ finish: "stop" });
    expect(sent).toHaveLength(2);
  }, 10_000);

  it("keeps every tier of the profile in one cache: none runs at low effort", () => {
    // A low-effort call's prefix is not read back at medium or high (probe, 24 Oct).
    for (const tier of Object.values(profiles.commandcode)) {
      expect(["medium", "high"]).toContain(tier.effort);
    }
  });

  it("refuses a model it has no price for, before spending", async () => {
    const { model, sent } = client([answer(USAGE)], "2026-10-24T08:00:00Z");
    await expect(model(request({ model: "zai-org/GLM-5.2" }))).rejects.toThrow(
      "has no price"
    );
    expect(sent).toHaveLength(0);
  });
});
