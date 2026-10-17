import Anthropic from "@anthropic-ai/sdk";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import type { z } from "zod";

import { costOf, stageConfig } from "./config";
import type { Stage, TokenUsage } from "./config";
import { LlmRefusalError } from "./refusal-error";

export class LlmOutputError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "LlmOutputError";
  }
}

export interface LlmCallRecord extends TokenUsage {
  stage: Stage;
  model: string;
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
}

const REQUEST_TIMEOUT_MS = 10 * 60 * 1000;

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
    model: string,
    inputHash: string
  ): Promise<z.infer<Schema>> => {
    const config = stageConfig[request.stage];
    const started = Date.now();
    let usage: TokenUsage = usageOf(null);
    let stopReason: string | null = null;
    let failure: string | null = null;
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
              effort: config.effort,
              // Plain JSON schema: parsing happens below, after refusals are handled.
              format: {
                type: "json_schema",
                schema: zodOutputFormat(request.schema).schema,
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
      if (message.stop_reason === "max_tokens") {
        throw new LlmOutputError(`${request.stage} output hit max_tokens`);
      }
      const text = message.content
        .flatMap((block) => (block.type === "text" ? [block.text] : []))
        .join("");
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
    const config = stageConfig[request.stage];
    const inputHash = await sha256(`${request.system}\n${request.prompt}`);
    try {
      return await attempt(request, config.model, inputHash);
    } catch (error) {
      // Retrying a refusal on the same model usually refuses again.
      if (error instanceof LlmRefusalError && config.fallbackModel) {
        return attempt(request, config.fallbackModel, inputHash);
      }
      throw error;
    }
  };

  return { run };
};

export type Llm = ReturnType<typeof createLlm>;
