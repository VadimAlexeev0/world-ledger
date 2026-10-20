import type { Effort, TokenUsage } from "./config";
import { LlmRefusalError } from "./refusal-error";
import type { LlmTool, ToolCall, ToolResult } from "./tools";

const RETRIES = 3;
const BASE_DELAY_MS = 1000;
const MAX_DELAY_MS = 30_000;
const RATE_LIMITED = 429;
const SERVER_ERROR = 500;
const MS_PER_SECOND = 1000;

export interface OpenRouterRequest {
  model: string;
  system: string;
  prompt: string;
  // The structured-output JSON schema the answer must follow.
  schema: Record<string, unknown>;
  schemaName: string;
  // A provider that enforces the schema, or JSON mode with the schema in the instructions.
  output: "schema" | "json";
  // Sent only to a model that reasons.
  effort: Effort | null;
  maxTokens: number;
  headers: Record<string, string>;
  // The turns so far after the prompt: the model's tool calls and their answers.
  turns: unknown[];
  tools: LlmTool[];
  // The last round answers without calling more tools.
  final: boolean;
}

export interface OpenRouterAnswer {
  text: string;
  usage: TokenUsage;
  // What OpenRouter billed, in USD; free models report 0.
  costUsd: number | null;
  stopReason: string | null;
  toolCalls: ToolCall[];
  // The turns that carry the conversation on once the calls are answered.
  continuation: (results: ToolResult[]) => unknown[];
}

interface CompletionMessage {
  content?: string | null;
  refusal?: string | null;
  tool_calls?: {
    id: string;
    type: "function";
    function: { name: string; arguments: string };
  }[];
  // Kept and sent back, so a reasoning model continues from its own thinking.
  reasoning_details?: unknown;
}

interface CompletionBody {
  choices?: {
    message?: CompletionMessage;
    finish_reason?: string | null;
  }[];
  usage?: {
    prompt_tokens?: number;
    completion_tokens?: number;
    cost?: number;
    prompt_tokens_details?: {
      cached_tokens?: number;
      cache_write_tokens?: number;
    };
  };
  error?: { code?: number; message?: string };
}

const retryable = (status: number) =>
  status === RATE_LIMITED || status >= SERVER_ERROR;

const delayOf = (response: Response, attempt: number) => {
  const after = Number(response.headers.get("retry-after"));
  const backoff = Math.min(MAX_DELAY_MS, BASE_DELAY_MS * 2 ** attempt);
  return Number.isFinite(after) && after > 0
    ? Math.min(MAX_DELAY_MS, after * MS_PER_SECOND)
    : backoff;
};

const sleep = (ms: number) =>
  // oxlint-disable-next-line promise/avoid-new -- timers have no promise form in a Worker
  new Promise((resolve) => {
    setTimeout(resolve, ms);
  });

const usageOf = (usage: CompletionBody["usage"]): TokenUsage => {
  const cached = usage?.prompt_tokens_details?.cached_tokens ?? 0;
  const written = usage?.prompt_tokens_details?.cache_write_tokens ?? 0;
  return {
    inputTokens: Math.max(0, (usage?.prompt_tokens ?? 0) - cached - written),
    outputTokens: usage?.completion_tokens ?? 0,
    cacheReadTokens: cached,
    cacheWriteTokens: written,
  };
};

// JSON mode only promises an object; the schema is spelled out and the answer validated after.
const jsonModeSystem = (request: OpenRouterRequest) =>
  `${request.system}\n\nAnswer with one JSON object and nothing else. It must follow this JSON schema exactly:\n${JSON.stringify(request.schema)}`;

const LAST_ROUND =
  "That was the last search this request allows. Answer now with the JSON object, without calling a tool.";

const bodyOf = (request: OpenRouterRequest) =>
  JSON.stringify({
    model: request.model,
    messages: [
      {
        role: "system",
        content:
          request.output === "schema"
            ? request.system
            : jsonModeSystem(request),
      },
      { role: "user", content: request.prompt },
      ...request.turns,
      // Free endpoints take no tool_choice of "none": the last round is told instead.
      ...(request.final && request.turns.length > 0
        ? [{ role: "user", content: LAST_ROUND }]
        : []),
    ],
    ...(request.tools.length > 0
      ? {
          tools: request.tools.map((tool) => ({
            type: "function",
            function: {
              name: tool.name,
              description: tool.description,
              parameters: tool.parameters,
            },
          })),
        }
      : {}),
    max_tokens: request.maxTokens,
    response_format:
      request.output === "schema"
        ? {
            type: "json_schema",
            json_schema: {
              name: request.schemaName,
              strict: true,
              schema: request.schema,
            },
          }
        : { type: "json_object" },
    ...(request.effort ? { reasoning: { effort: request.effort } } : {}),
    // Only providers that honour every parameter serve the request; the model never changes.
    provider: { require_parameters: true },
    usage: { include: true },
  });

// A model's arguments that are not JSON reach the tool as text, which answers that they fail.
const parseArguments = (text: string): unknown => {
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
};

const answerOf = (body: CompletionBody): OpenRouterAnswer => {
  const choice = body.choices?.[0];
  const refusal = choice?.message?.refusal;
  if (refusal || choice?.finish_reason === "content_filter") {
    throw new LlmRefusalError(refusal ? "refusal" : "content_filter");
  }
  const message = choice?.message ?? {};
  const toolCalls = (message.tool_calls ?? []).map((call) => ({
    id: call.id,
    name: call.function.name,
    input: parseArguments(call.function.arguments),
  }));
  return {
    text: message.content ?? "",
    usage: usageOf(body.usage),
    costUsd: body.usage?.cost ?? null,
    stopReason: choice?.finish_reason ?? null,
    toolCalls,
    continuation: (results) => [
      {
        role: "assistant",
        content: message.content ?? "",
        tool_calls: message.tool_calls,
        ...(message.reasoning_details
          ? { reasoning_details: message.reasoning_details }
          : {}),
      },
      ...results.map((result) => ({
        role: "tool",
        tool_call_id: result.id,
        content: result.content,
      })),
    ],
  };
};

/**
 * One structured answer from a model on OpenRouter, through AI Gateway: the same schema the
 * Anthropic path sends, honoured only by providers that support it. Rate limits and server
 * errors are retried with backoff; every request goes through `fetch`, so each is traced.
 */
export const callOpenRouter = async (
  options: {
    apiKey: string;
    baseURL: string;
    fetch: typeof fetch;
    timeoutMs: number;
  },
  request: OpenRouterRequest
): Promise<OpenRouterAnswer> => {
  const body = bodyOf(request);
  for (let attempt = 0; ; attempt += 1) {
    // oxlint-disable-next-line no-await-in-loop -- retries wait for the previous answer
    const response = await options.fetch(
      `${options.baseURL}/v1/chat/completions`,
      {
        method: "POST",
        headers: {
          ...request.headers,
          authorization: `Bearer ${options.apiKey}`,
          "content-type": "application/json",
        },
        body,
        signal: AbortSignal.timeout(options.timeoutMs),
      }
    );
    // oxlint-disable-next-line no-await-in-loop -- the body decides whether to retry
    const answer = (await response.json().catch(() => ({}))) as CompletionBody;
    if (response.ok && !answer.error) {
      return answerOf(answer);
    }
    const status = answer.error?.code ?? response.status;
    if (!retryable(status) || attempt >= RETRIES) {
      throw new Error(
        `OpenRouter ${status}: ${answer.error?.message ?? response.statusText}`
      );
    }
    // oxlint-disable-next-line no-await-in-loop -- backoff between attempts
    await sleep(delayOf(response, attempt));
  }
};
