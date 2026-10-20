import Anthropic from "@anthropic-ai/sdk";
import type { ModelChoice, ModelProfile } from "@world-ledger/db/schema/app";
import type { LlmAttempt } from "@world-ledger/db/schema/ledger";
import type { z } from "zod";

import {
  BATCH_PRICE_SHARE,
  costOf,
  efforts,
  lowerEffort,
  stageConfig,
} from "./config";
import type { Effort, Stage, TokenUsage } from "./config";
import { callOpenRouter } from "./openrouter";
import { outputSchema } from "./output-schema";
import { LlmRefusalError } from "./refusal-error";
import { answerCalls } from "./tools";
import type { LlmTool, ToolCall, ToolResult } from "./tools";

export class LlmOutputError extends Error {
  // Thinking used up the output budget: a retry at lower effort can fit, the same request cannot.
  readonly truncated: boolean;
  // The answer is not JSON in the schema: a slip a model held only by its prompt can make once.
  readonly malformed: boolean;

  constructor(message: string, { truncated = false, malformed = false } = {}) {
    super(message);
    this.name = "LlmOutputError";
    this.truncated = truncated;
    this.malformed = malformed;
  }
}

export interface LlmCallRecord extends TokenUsage {
  stage: Stage;
  model: string;
  // None for a model that takes no reasoning effort.
  effort: Effort | null;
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
  // OpenRouter through AI Gateway, for versions that run its models.
  openRouter?: { apiKey: string; baseURL: string };
  // The version's model choices, read on the first call; the code's own models when absent.
  profile?: () => Promise<ModelProfile>;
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
  // Overrides the version's model for this one request, e.g. to try a model.
  choice?: ModelChoice;
  // Functions the model may call before it answers, such as a search of the ledger. Each round of
  // calls is a request of its own; a model that takes no tools answers without them.
  tools?: LlmTool[];
  // Rounds of calls before the model must answer.
  toolRounds?: number;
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
  // Per request: the effort and model sent, and the input hash its cost record carries.
  sent: Record<
    string,
    { effort: Effort | null; inputHash: string; choice?: ModelChoice | null }
  >;
  // Requests left out for being too long, which would fail live the same way.
  rejected: string[];
}

// A refusal is final, as live; any other failure gets one live attempt, which can retry at a
// lower effort after a truncation.
export type BatchOutcome<T> =
  | { ok: true; data: T }
  | { ok: false; final: boolean; error: string };

const REQUEST_TIMEOUT_MS = 10 * 60 * 1000;
const PER_MILLION = 1_000_000;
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

const DEFAULT_TOOL_ROUNDS = 2;

/** The turns after the prompt, and the tools offered, in one round of a request. */
interface Round {
  turns: unknown[];
  tools: LlmTool[];
  // The last round answers without calling more tools.
  final: boolean;
}

const NO_TOOLS: Round = { turns: [], tools: [], final: true };

const paramsOf = (
  request: LlmRequest<z.ZodType>,
  effort: Effort | null,
  model: string,
  round: Round = NO_TOOLS
): Anthropic.MessageCreateParamsNonStreaming => {
  const config = stageConfig[request.stage];
  return {
    model,
    max_tokens: config.maxTokens,
    system: [
      {
        type: "text",
        text: request.system,
        cache_control: { type: "ephemeral" },
      },
    ],
    messages: [
      { role: "user", content: request.prompt },
      ...(round.turns as Anthropic.MessageParam[]),
    ],
    ...(round.tools.length > 0
      ? {
          tools: round.tools.map((tool) => ({
            name: tool.name,
            description: tool.description,
            input_schema: tool.parameters as Anthropic.Tool.InputSchema,
          })),
          tool_choice: round.final ? { type: "none" } : { type: "auto" },
        }
      : {}),
    output_config: {
      ...(effort ? { effort } : {}),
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

// A model in JSON mode sometimes fences its answer as markdown, most often after tool turns.
const FENCED = /^\s*```(?:json)?\s*(?<body>[\s\S]*?)\s*```\s*$/u;

/** The request's output from the model's text, or why the text cannot be used. */
const parseOutput = <Schema extends z.ZodType>(
  request: Pick<LlmRequest<Schema>, "stage" | "schema">,
  text: string
): z.infer<Schema> => {
  let json: unknown;
  try {
    json = JSON.parse(FENCED.exec(text)?.groups?.body ?? text);
  } catch {
    throw new LlmOutputError(`${request.stage} returned invalid JSON`, {
      malformed: true,
    });
  }
  const parsed = request.schema.safeParse(json);
  if (!parsed.success) {
    throw new LlmOutputError(
      `${request.stage} output failed validation: ${parsed.error.message}`,
      { malformed: true }
    );
  }
  return parsed.data;
};

/** The request's output from a finished message, or why the message cannot be used. */
const readMessage = <Schema extends z.ZodType>(
  request: Pick<LlmRequest<Schema>, "stage" | "schema">,
  message: Anthropic.Message
): z.infer<Schema> => {
  if (message.stop_reason === "refusal") {
    throw new LlmRefusalError(message.stop_details?.category ?? null);
  }
  if (message.stop_reason === "max_tokens") {
    throw new LlmOutputError(`${request.stage} output hit max_tokens`, {
      truncated: true,
    });
  }
  return parseOutput(request, textOf(message));
};

/**
 * The effort a picked model is sent: the one asked when the model takes it, else the nearest it
 * takes below, else its lowest; none for a model that takes no effort.
 */
const fitEffort = (
  effort: Effort,
  choice: ModelChoice | null
): Effort | null => {
  const taken = choice?.efforts;
  if (!taken) {
    return effort;
  }
  const offered = efforts.filter((level) => taken.includes(level));
  const asked = efforts.indexOf(effort);
  return (
    offered.findLast((level) => efforts.indexOf(level) <= asked) ??
    offered[0] ??
    null
  );
};

/** What a call costs: the provider's own bill when it reports one, else the known or picked price. */
const priceCall = (
  model: string,
  usage: TokenUsage,
  choice: ModelChoice | null
) => {
  const { price } = choice ?? {};
  if (!price) {
    return costOf(model, usage);
  }
  return (
    (usage.inputTokens * price.input +
      usage.outputTokens * price.output +
      usage.cacheReadTokens * price.cacheRead +
      usage.cacheWriteTokens * price.cacheWrite) /
    PER_MILLION
  );
};

// A free model's output costs nothing: thinking at a high effort gets room, rather than a cut-off
// and a retry that spends one of the day's requests.
const FREE_OUTPUT_TOKENS = 64_000;

const outputBudget = (stage: Stage, choice: ModelChoice) => {
  const { maxTokens } = stageConfig[stage];
  const free = choice.price?.input === 0 && choice.price.output === 0;
  return free ? Math.max(FREE_OUTPUT_TOKENS, maxTokens) : maxTokens;
};

/** One answer from a provider, read into the request's output on demand. */
interface Answer<Schema extends z.ZodType> {
  usage: TokenUsage;
  stopReason: string | null;
  outputChars: number;
  // What the provider billed, when it says.
  costUsd: number | null;
  output: () => z.infer<Schema>;
  toolCalls: ToolCall[];
  // The turns that carry the conversation on once the calls are answered.
  continuation: (results: ToolResult[]) => unknown[];
}

/** A round's outcome: the request's output, or tool calls to answer before the next round. */
type Step<T> =
  | { done: true; output: T }
  | {
      done: false;
      calls: ToolCall[];
      continuation: (results: ToolResult[]) => unknown[];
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
  const traced = tracingFetch(open);
  const client = new Anthropic({
    apiKey: options.apiKey,
    baseURL: options.baseURL,
    maxRetries: 3,
    timeout: REQUEST_TIMEOUT_MS,
    fetch: traced,
  });
  let profile: Promise<ModelProfile> | null = null;

  /** The model a stage runs on in this version: its own pick, the version's, or the code's. */
  const choiceFor = async (
    request: Pick<LlmRequest<z.ZodType>, "stage" | "choice">
  ): Promise<ModelChoice | null> => {
    if (request.choice) {
      return request.choice;
    }
    profile ??= options.profile?.() ?? Promise.resolve({});
    const models = await profile;
    return models.stages?.[request.stage] ?? models.all ?? null;
  };

  const callAnthropic = async <Schema extends z.ZodType>(
    request: LlmRequest<Schema>,
    effort: Effort | null,
    model: string,
    round: Round,
    headers: Record<string, string>
  ): Promise<Answer<Schema>> => {
    const message = await client.messages
      .stream(paramsOf(request, effort, model, round), { headers })
      .finalMessage();
    return {
      usage: usageOf(message.usage),
      stopReason: message.stop_reason,
      outputChars: textOf(message).length,
      costUsd: null,
      output: () => readMessage(request, message),
      toolCalls: message.content.flatMap((block) =>
        block.type === "tool_use"
          ? [{ id: block.id, name: block.name, input: block.input }]
          : []
      ),
      // Thinking blocks go back as they came, as tool use requires.
      continuation: (results) => [
        { role: "assistant", content: message.content },
        {
          role: "user",
          content: results.map((result) => ({
            type: "tool_result",
            tool_use_id: result.id,
            content: result.content,
          })),
        },
      ],
    };
  };

  const callRouted = async <Schema extends z.ZodType>(
    request: LlmRequest<Schema>,
    effort: Effort | null,
    choice: ModelChoice,
    round: Round,
    headers: Record<string, string>
  ): Promise<Answer<Schema>> => {
    if (!options.openRouter) {
      throw new Error("No OpenRouter key is configured");
    }
    const answer = await callOpenRouter(
      { ...options.openRouter, fetch: traced, timeoutMs: REQUEST_TIMEOUT_MS },
      {
        model: choice.model,
        system: request.system,
        prompt: request.prompt,
        schema: outputSchema(request.schema),
        schemaName: request.stage,
        output: choice.output ?? "schema",
        effort,
        maxTokens: outputBudget(request.stage, choice),
        headers,
        ...round,
      }
    );
    return {
      usage: answer.usage,
      stopReason: answer.stopReason,
      outputChars: answer.text.length,
      costUsd: answer.costUsd,
      toolCalls: answer.toolCalls,
      continuation: answer.continuation,
      output: () => {
        if (answer.stopReason === "length") {
          throw new LlmOutputError(`${request.stage} output hit max_tokens`, {
            truncated: true,
          });
        }
        // The provider gave up mid-answer, with an error or no reason at all, as free endpoints do
        // after about three minutes: like a cut-off, a lower effort can finish where this cannot.
        if (answer.stopReason === "error" || answer.stopReason === null) {
          throw new LlmOutputError(
            `${request.stage} provider stopped before answering`,
            { truncated: true }
          );
        }
        return parseOutput(request, answer.text);
      },
    };
  };

  // A paid call's result must survive a failed cost write; the write is retried nowhere.
  const record = async (call: LlmCallRecord) => {
    await options.record?.(call).catch((error: unknown) => {
      console.error("llm call record failed", call.stage, error);
    });
  };

  /** One request: the output, or the tool calls the model made in this round. */
  const attempt = async <Schema extends z.ZodType>(
    request: LlmRequest<Schema>,
    effort: Effort,
    inputHash: string,
    turns: unknown[],
    final: boolean
  ): Promise<Step<z.infer<Schema>>> => {
    const choice = await choiceFor(request);
    const model = choice?.model ?? stageConfig[request.stage].model;
    const sent = fitEffort(effort, choice);
    const round: Round = {
      turns,
      tools: choice?.tools === false ? [] : (request.tools ?? []),
      final,
    };
    const started = Date.now();
    let usage: TokenUsage = usageOf(null);
    let stopReason: string | null = null;
    let failure: string | null = null;
    let outputChars = 0;
    let billed: number | null = null;
    const callId = crypto.randomUUID();
    const attempts: LlmAttempt[] = [];
    open.set(callId, attempts);
    const headers = {
      [ATTEMPT_HEADER]: callId,
      "cf-aig-metadata": JSON.stringify({
        stage: request.stage,
        ref: request.refId ?? null,
        turns: turns.length,
      }),
    };
    try {
      const answer =
        choice?.provider === "openrouter"
          ? await callRouted(request, sent, choice, round, headers)
          : await callAnthropic(request, sent, model, round, headers);
      ({ usage, stopReason, outputChars } = answer);
      billed = answer.costUsd;
      if (answer.toolCalls.length > 0 && !final && round.tools.length > 0) {
        return {
          done: false,
          calls: answer.toolCalls,
          continuation: answer.continuation,
        };
      }
      return { done: true, output: answer.output() };
    } catch (error) {
      failure = error instanceof Error ? error.message : String(error);
      throw error;
    } finally {
      open.delete(callId);
      await record({
        ...usage,
        stage: request.stage,
        model,
        effort: sent,
        outputChars,
        promptVersion: request.promptVersion,
        inputHash,
        refId: request.refId ?? null,
        costUsd: billed ?? priceCall(model, usage, choice),
        latencyMs: Date.now() - started,
        stopReason,
        error: failure,
        batch: false,
        attempts,
      });
    }
  };

  /** The rounds of one request at one effort: tool calls answered until the model answers. */
  const converse = async <Schema extends z.ZodType>(
    request: LlmRequest<Schema>,
    effort: Effort,
    inputHash: string
  ): Promise<z.infer<Schema>> => {
    const tools = request.tools ?? [];
    const rounds =
      tools.length > 0 ? (request.toolRounds ?? DEFAULT_TOOL_ROUNDS) : 0;
    const turns: unknown[] = [];
    for (let round = 0; ; round += 1) {
      // oxlint-disable-next-line no-await-in-loop -- each round reads the answers to the last
      const step = await attempt(
        request,
        effort,
        inputHash,
        turns,
        round >= rounds
      );
      if (step.done) {
        return step.output;
      }
      // oxlint-disable-next-line no-await-in-loop -- the next round needs these answers
      turns.push(...step.continuation(await answerCalls(tools, step.calls)));
    }
  };

  const run = async <Schema extends z.ZodType>(
    request: LlmRequest<Schema>
  ): Promise<z.infer<Schema>> => {
    if (tooLong(request)) {
      throw new LlmOutputError(`${request.stage} prompt is too long`);
    }
    const choice = await choiceFor(request);
    const effort =
      request.effort ?? choice?.effort ?? stageConfig[request.stage].effort;
    const inputHash = await sha256(`${request.system}\n${request.prompt}`);
    let current = effort;
    // A model held to the schema only by its prompt slips now and then, a quote or a comma; the
    // same request usually comes back whole. A provider that enforces the schema fails alike.
    let resends = choice?.output === "json" ? 1 : 0;
    for (;;) {
      try {
        // oxlint-disable-next-line no-await-in-loop -- each retry follows the one that ran out
        return await converse(request, current, inputHash);
      } catch (error) {
        // Refusals are final (Haiku 5.5 usually refuses a resend), and so is any other output
        // error. A cut-off steps down an effort at a time, since less thinking leaves room for
        // the answer.
        const lower = lowerEffort(current);
        if (error instanceof LlmOutputError && error.malformed && resends > 0) {
          resends -= 1;
        } else if (
          error instanceof LlmOutputError &&
          error.truncated &&
          lower
        ) {
          current = lower;
        } else {
          throw error;
        }
      }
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
        const choice = await choiceFor(item);
        // Message Batches are Anthropic's; a version on another provider runs its backlog live.
        if (choice && choice.provider !== "anthropic") {
          throw new Error(
            `${item.stage} runs on ${choice.provider}, which has no batch API`
          );
        }
        const effort = fitEffort(
          item.effort ?? choice?.effort ?? stageConfig[item.stage].effort,
          choice
        );
        sent[item.customId] = {
          effort,
          inputHash: await sha256(`${item.system}\n${item.prompt}`),
          choice,
        };
        const model = choice?.model ?? stageConfig[item.stage].model;
        return {
          custom_id: item.customId,
          params: paramsOf(item, effort, model),
        };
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
      const choice = sent.choice ?? null;
      const model = choice?.model ?? stageConfig[request.stage].model;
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
        costUsd: priceCall(model, usage, choice) * BATCH_PRICE_SHARE,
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

  /** The model a stage runs on in this version, for the provenance its records keep. */
  const modelOf = async (stage: Stage): Promise<string> => {
    const choice = await choiceFor({ stage });
    return choice?.model ?? stageConfig[stage].model;
  };

  return { run, submitBatch, batchEnded, collectBatch, modelOf };
};

export type Llm = ReturnType<typeof createLlm>;
