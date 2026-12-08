import { describe, expect, it } from "vitest";

import type { ModelRequest } from "../src/harness/model";
import { createProviders } from "../src/harness/providers";

// OpenRouter reports each turn's cost, so a model it serves needs no price of ours.
const request: ModelRequest = {
  model: "test/model",
  provider: "openrouter",
  messages: [{ role: "user", content: "Hello" }],
  tools: [],
  effort: "low",
  maxTokens: 10,
};

const answer = () =>
  Response.json({
    choices: [{ message: { content: "Hi" }, finish_reason: "stop" }],
    usage: { prompt_tokens: 1, completion_tokens: 1, cost: 0.0001 },
    provider: "Test",
  });

describe("a chat provider", () => {
  it("tries again when the connection drops", async () => {
    let calls = 0;
    const model = createProviders(
      { openrouter: { apiKey: "key", baseURL: "https://gateway.example" } },
      {
        fetch: () => {
          calls += 1;
          return calls === 1
            ? Promise.reject(new TypeError("fetch failed"))
            : Promise.resolve(answer());
        },
      }
    );
    const reply = await model(request);
    expect(calls).toBe(2);
    expect(reply.message.content).toBe("Hi");
  });

  it("does not try again when the request timed out", async () => {
    let calls = 0;
    const model = createProviders(
      { openrouter: { apiKey: "key", baseURL: "https://gateway.example" } },
      {
        fetch: () => {
          calls += 1;
          return Promise.reject(new DOMException("timed out", "TimeoutError"));
        },
      }
    );
    await expect(model(request)).rejects.toThrow("timed out");
    expect(calls).toBe(1);
  });
});
