import Anthropic from "@anthropic-ai/sdk";
import type { z } from "zod";

import { costOf, lowerEffort, stageConfig } from "./config";
import type { Effort, Stage, TokenUsage } from "./config";
import { outputSchema } from "./output-schema";
import { LlmRefusalError } from "./refusal-error";

export class LlmOutputError extends Error {
  // Thinking used up the output budget: a retry at lower effort can fit, the same request cannot.
  readonly truncated: boolean;

  constructor(message: string, truncated = false) {
    super(message);
    this.name = "LlmOutputError";
    this.truncated = truncated;
  }
}

export interface LlmCallRecord extends TokenUsage {
  stage: Stage;
  model: string;
  effort: Effort;
  // Visible output length: set against output tokens it shows how much went to thinking.
  outputChars: number;
  promptVersion: string;
  inputHash: string;
  refId: string | null;
  costUsd: number;
  latencyMs: number;
  stopReason: string | null;
  error: string | null;
}

export interface LlmOptions {
  apiKey: string;
  // AI Gateway endpoint for Anthropic; the provider default when absent.
  baseURL?: string;
  record?: (call: LlmCallRecord) => Promise<void>;
}

export interface LlmRequest<Schema extends z.ZodType> {
  stage: Stage;
  promptVersion: string;
  system: string;
  prompt: string;
  schema: Schema;
  refId?: string;
  // Overrides the stage's effort, e.g. to escalate an ambiguous decision.
  effort?: Effort;
}

const REQUEST_TIMEOUT_MS = 10 * 60 * 1000;
// Haiku 5.5 bills every token of a prompt over 100k tokens at five times the rate. No stage
// should come near; this many characters is a backstop well under that line in any script.
const MAX_PROMPT_CHARS = 150_000;

const sha256 = async (input: string): Promise<string> => {
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(input)
  );
  return [...new Uint8Array(digest)]
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");
};

const usageOf = (usage: Anthropic.Usage | null): TokenUsage => ({
  inputTokens: usage?.input_tokens ?? 0,
  outputTokens: usage?.output_tokens ?? 0,
  cacheReadTokens: usage?.cache_read_input_tokens ?? 0,
  cacheWriteTokens: usage?.cache_creation_input_tokens ?? 0,
});

export const createLlm = (options: LlmOptions) => {
  const client = new Anthropic({
    apiKey: options.apiKey,
    baseURL: options.baseURL,
    maxRetries: 3,
    timeout: REQUEST_TIMEOUT_MS,
  });

  const attempt = async <Schema extends z.ZodType>(
    request: LlmRequest<Schema>,
    effort: Effort,
    inputHash: string
  ): Promise<z.infer<Schema>> => {
    const config = stageConfig[request.stage];
    const { model } = config;
    const started = Date.now();
    let usage: TokenUsage = usageOf(null);
    let stopReason: string | null = null;
    let failure: string | null = null;
    let outputChars = 0;
    try {
      const message = await client.messages
        .stream(
          {
            model,
            max_tokens: config.maxTokens,
            system: [
              {
                type: "text",
                text: request.system,
                cache_control: { type: "ephemeral" },
              },
            ],
            messages: [{ role: "user", content: request.prompt }],
            output_config: {
              effort,
              // Plain JSON schema: parsing happens below, after refusals are handled.
              format: {
                type: "json_schema",
                schema: outputSchema(request.schema),
              },
            },
          },
          {
            headers: {
              "cf-aig-metadata": JSON.stringify({
                stage: request.stage,
                ref: request.refId ?? null,
              }),
            },
          }
        )
        .finalMessage();
      usage = usageOf(message.usage);
      stopReason = message.stop_reason;
      if (message.stop_reason === "refusal") {
        throw new LlmRefusalError(message.stop_details?.category ?? null);
      }
      const text = message.content
        .flatMap((block) => (block.type === "text" ? [block.text] : []))
        .join("");
      outputChars = text.length;
      if (message.stop_reason === "max_tokens") {
        throw new LlmOutputError(
          `${request.stage} output hit max_tokens`,
          true
        );
      }
      let json: unknown;
      try {
        json = JSON.parse(text);
      } catch {
        throw new LlmOutputError(`${request.stage} returned invalid JSON`);
      }
      const parsed = request.schema.safeParse(json);
      if (!parsed.success) {
        throw new LlmOutputError(
          `${request.stage} output failed validation: ${parsed.error.message}`
        );
      }
      return parsed.data;
    } catch (error) {
      failure = error instanceof Error ? error.message : String(error);
      throw error;
    } finally {
      // A paid call's result must survive a failed cost write; the write is retried nowhere.
      await options
        .record?.({
          ...usage,
          stage: request.stage,
          model,
          effort,
          outputChars,
          promptVersion: request.promptVersion,
          inputHash,
          refId: request.refId ?? null,
          costUsd: costOf(model, usage),
          latencyMs: Date.now() - started,
          stopReason,
          error: failure,
        })
        .catch((error: unknown) => {
          console.error("llm call record failed", request.stage, error);
        });
    }
  };

  const run = async <Schema extends z.ZodType>(
    request: LlmRequest<Schema>
  ): Promise<z.infer<Schema>> => {
    if (request.system.length + request.prompt.length > MAX_PROMPT_CHARS) {
      throw new LlmOutputError(`${request.stage} prompt is too long`);
    }
    const effort = request.effort ?? stageConfig[request.stage].effort;
    const inputHash = await sha256(`${request.system}\n${request.prompt}`);
    try {
      return await attempt(request, effort, inputHash);
    } catch (error) {
      // Refusals are final (Haiku 5.5 usually refuses a resend), and so is any other output
      // error: the same request would fail the same way. Only a truncation gets one retry.
      const lower = lowerEffort(effort);
      if (error instanceof LlmOutputError && error.truncated && lower) {
        return attempt(request, lower, inputHash);
      }
      throw error;
    }
  };

  return { run };
};

export type Llm = ReturnType<typeof createLlm>;
