import Anthropic from "@anthropic-ai/sdk";
import type { LlmAttempt } from "@world-ledger/db/schema/ledger";
import type { z } from "zod";

import { BATCH_PRICE_SHARE, costOf, lowerEffort, stageConfig } from "./config";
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
  batch: boolean;
  // One per HTTP request: the client retries overloads and rate limits on its own.
  attempts: LlmAttempt[];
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

// A request sent through the Message Batches API, matched to its result by `customId`.
export interface BatchItem<
  Schema extends z.ZodType,
> extends LlmRequest<Schema> {
  customId: string;
}

export interface SubmittedBatch {
  batchId: string;
  submittedAt: number;
  // Per request: the effort sent and the input hash its cost record carries.
  sent: Record<string, { effort: Effort; inputHash: string }>;
  // Requests left out for being too long, which would fail live the same way.
  rejected: string[];
}

// A refusal is final, as live; any other failure gets one live attempt, which can retry at a
// lower effort after a truncation.
export type BatchOutcome<T> =
  | { ok: true; data: T }
  | { ok: false; final: boolean; error: string };

const REQUEST_TIMEOUT_MS = 10 * 60 * 1000;
// Marks a call's requests so its attempts can be told apart; stripped before sending.
const ATTEMPT_HEADER = "x-ledger-call";
const GATEWAY_LOG_HEADER = "cf-aig-log-id";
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

const tooLong = (request: LlmRequest<z.ZodType>) =>
  request.system.length + request.prompt.length > MAX_PROMPT_CHARS;

const paramsOf = (
  request: LlmRequest<z.ZodType>,
  effort: Effort
): Anthropic.MessageCreateParamsNonStreaming => {
  const config = stageConfig[request.stage];
  return {
    model: config.model,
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
  };
};

const textOf = (message: Anthropic.Message): string =>
  message.content
    .flatMap((block) => (block.type === "text" ? [block.text] : []))
    .join("");

/** The request's output from a finished message, or why the message cannot be used. */
const readMessage = <Schema extends z.ZodType>(
  request: Pick<LlmRequest<Schema>, "stage" | "schema">,
  message: Anthropic.Message
): z.infer<Schema> => {
  if (message.stop_reason === "refusal") {
    throw new LlmRefusalError(message.stop_details?.category ?? null);
  }
  if (message.stop_reason === "max_tokens") {
    throw new LlmOutputError(`${request.stage} output hit max_tokens`, true);
  }
  let json: unknown;
  try {
    json = JSON.parse(textOf(message));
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
};

/**
 * A fetch that notes every request of a marked call, so the record shows the retries the client
 * made and the gateway log of each.
 */
const tracingFetch = (open: Map<string, LlmAttempt[]>) => {
  const traced = async (
    input: string | URL | Request,
    init?: RequestInit
  ): Promise<Response> => {
    const headers = new Headers(init?.headers);
    const attempts = open.get(headers.get(ATTEMPT_HEADER) ?? "");
    headers.delete(ATTEMPT_HEADER);
    const started = Date.now();
    try {
      const response = await fetch(input, { ...init, headers });
      attempts?.push({
        status: response.status,
        logId: response.headers.get(GATEWAY_LOG_HEADER),
        ms: Date.now() - started,
      });
      return response;
    } catch (error) {
      attempts?.push({ status: 0, logId: null, ms: Date.now() - started });
      throw error;
    }
  };
  return traced;
};

export const createLlm = (options: LlmOptions) => {
  const open = new Map<string, LlmAttempt[]>();
  const client = new Anthropic({
    apiKey: options.apiKey,
    baseURL: options.baseURL,
    maxRetries: 3,
    timeout: REQUEST_TIMEOUT_MS,
    fetch: tracingFetch(open),
  });

  // A paid call's result must survive a failed cost write; the write is retried nowhere.
  const record = async (call: LlmCallRecord) => {
    await options.record?.(call).catch((error: unknown) => {
      console.error("llm call record failed", call.stage, error);
    });
  };

  const attempt = async <Schema extends z.ZodType>(
    request: LlmRequest<Schema>,
    effort: Effort,
    inputHash: string
  ): Promise<z.infer<Schema>> => {
    const { model } = stageConfig[request.stage];
    const started = Date.now();
    let usage: TokenUsage = usageOf(null);
    let stopReason: string | null = null;
    let failure: string | null = null;
    let outputChars = 0;
    const callId = crypto.randomUUID();
    const attempts: LlmAttempt[] = [];
    open.set(callId, attempts);
    try {
      const message = await client.messages
        .stream(paramsOf(request, effort), {
          headers: {
            [ATTEMPT_HEADER]: callId,
            "cf-aig-metadata": JSON.stringify({
              stage: request.stage,
              ref: request.refId ?? null,
            }),
          },
        })
        .finalMessage();
      usage = usageOf(message.usage);
      stopReason = message.stop_reason;
      outputChars = textOf(message).length;
      return readMessage(request, message);
    } catch (error) {
      failure = error instanceof Error ? error.message : String(error);
      throw error;
    } finally {
      open.delete(callId);
      await record({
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
        batch: false,
        attempts,
      });
    }
  };

  const run = async <Schema extends z.ZodType>(
    request: LlmRequest<Schema>
  ): Promise<z.infer<Schema>> => {
    if (tooLong(request)) {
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

  // Message Batches (§6.9): the same requests at half the price, answered within a day.
  const submitBatch = async (
    items: BatchItem<z.ZodType>[]
  ): Promise<SubmittedBatch> => {
    const accepted = items.filter((item) => !tooLong(item));
    const sent: SubmittedBatch["sent"] = {};
    const requests = await Promise.all(
      accepted.map(async (item) => {
        const effort = item.effort ?? stageConfig[item.stage].effort;
        sent[item.customId] = {
          effort,
          inputHash: await sha256(`${item.system}\n${item.prompt}`),
        };
        return { custom_id: item.customId, params: paramsOf(item, effort) };
      })
    );
    const rejected = items.filter(tooLong).map((item) => item.customId);
    if (requests.length === 0) {
      return { batchId: "", submittedAt: Date.now(), sent, rejected };
    }
    const batch = await client.messages.batches.create({ requests });
    return { batchId: batch.id, submittedAt: Date.now(), sent, rejected };
  };

  const batchEnded = async (batchId: string): Promise<boolean> => {
    if (batchId === "") {
      return true;
    }
    const batch = await client.messages.batches.retrieve(batchId);
    return batch.processing_status === "ended";
  };

  const collectBatch = async <Schema extends z.ZodType>(
    request: Pick<LlmRequest<Schema>, "stage" | "promptVersion" | "schema">,
    submitted: SubmittedBatch
  ): Promise<Map<string, BatchOutcome<z.infer<Schema>>>> => {
    const outcomes = new Map<string, BatchOutcome<z.infer<Schema>>>();
    const results =
      submitted.batchId === ""
        ? []
        : await client.messages.batches.results(submitted.batchId);
    for await (const { custom_id: id, result } of results) {
      const sent = submitted.sent[id];
      if (!sent) {
        continue;
      }
      if (result.type !== "succeeded") {
        outcomes.set(id, {
          ok: false,
          final: false,
          error:
            result.type === "errored"
              ? `batch errored: ${result.error.error.type}`
              : `batch ${result.type}`,
        });
        continue;
      }
      const { message } = result;
      const usage = usageOf(message.usage);
      let failure: string | null = null;
      try {
        outcomes.set(id, { ok: true, data: readMessage(request, message) });
      } catch (error) {
        failure = error instanceof Error ? error.message : String(error);
        outcomes.set(id, {
          ok: false,
          final: error instanceof LlmRefusalError,
          error: failure,
        });
      }
      const { model } = stageConfig[request.stage];
      // oxlint-disable-next-line no-await-in-loop -- one cost row per result, in stream order
      await record({
        ...usage,
        stage: request.stage,
        model,
        effort: sent.effort,
        outputChars: textOf(message).length,
        promptVersion: request.promptVersion,
        inputHash: sent.inputHash,
        refId: id,
        costUsd: costOf(model, usage) * BATCH_PRICE_SHARE,
        // From submission to collection: what a backlog document waited.
        latencyMs: Date.now() - submitted.submittedAt,
        stopReason: message.stop_reason,
        error: failure,
        batch: true,
        attempts: [],
      });
    }
    for (const id of Object.keys(submitted.sent)) {
      if (!outcomes.has(id)) {
        outcomes.set(id, {
          ok: false,
          final: false,
          error: "missing from batch results",
        });
      }
    }
    return outcomes;
  };

  return { run, submitBatch, batchEnded, collectBatch };
};

export type Llm = ReturnType<typeof createLlm>;
