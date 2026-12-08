import { describe, expect, it } from "vitest";

import { createModel } from "../src/harness/model";

const request = {
  model: "test/model",
  provider: "openrouter",
  messages: [{ role: "user", content: "Hello" }],
  tools: [],
  effort: "low",
  maxTokens: 10,
} as unknown as Parameters<ReturnType<typeof createModel>>[0];

const answer = () =>
  Response.json({
    choices: [{ message: { content: "Hi" }, finish_reason: "stop" }],
    usage: { prompt_tokens: 1, completion_tokens: 1, cost: 0.0001 },
    provider: "Test",
  });

describe("createModel", () => {
  it("tries again when the connection drops", async () => {
    let calls = 0;
    const model = createModel({
      apiKey: "key",
      baseURL: "https://gateway.example",
      fetch: () => {
        calls += 1;
        return calls === 1
          ? Promise.reject(new TypeError("fetch failed"))
          : Promise.resolve(answer());
      },
    });
    const reply = await model(request);
    expect(calls).toBe(2);
    expect(reply.message.content).toBe("Hi");
  });

  it("does not try again when the request timed out", async () => {
    let calls = 0;
    const model = createModel({
      apiKey: "key",
      baseURL: "https://gateway.example",
      fetch: () => {
        calls += 1;
        return Promise.reject(new DOMException("timed out", "TimeoutError"));
      },
    });
    await expect(model(request)).rejects.toThrow("timed out");
    expect(calls).toBe(1);
  });
});
