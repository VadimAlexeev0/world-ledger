import { catalogueModel, costOf } from "./catalogue";
import type {
  Effort,
  Message,
  Model,
  ModelReply,
  ToolCall,
  Usage,
} from "./model";
import { ModelError } from "./model-error";
import { RefusalError } from "./refusal-error";
import { sendWithRetry } from "./retry";

// OpenAI's Chat Completions behind the Model interface, for every provider that speaks it. Each
// provider has its dialect: how it takes effort, what else it needs in the body, how it sends
// reasoning back.
//
// OpenRouter reports each turn's cost; Command Code does not, so code prices its turns from the
// catalogue and the daily cap counts what it cannot see. One model on Command Code is served from
// more than one upstream: in a probe (24 Oct) DeepSeek's reasoning came back as DeepSeek's
// `reasoning_content` on one call and as OpenRouter's `reasoning_details` on the next. Either form
// is kept and goes back in both, so whichever upstream takes the next turn finds the reasoning of
// the exchange in progress, which DeepSeek requires between tool calls.

export type ChatDialect = "openrouter" | "commandcode";

export interface ChatOptions {
  provider: string;
  dialect: ChatDialect;
  reportsCost: boolean;
  apiKey: string;
  // The provider's endpoint, through the gateway or direct, without /v1.
  baseURL: string;
  fetch?: typeof fetch;
  timeoutMs?: number;
  now?: () => Date;
  title?: string;
  extra?: Record<string, unknown>;
}

// Command Code's open models take three levels.
const COMMANDCODE_EFFORT: Record<Effort, string> = {
  minimal: "low",
  low: "low",
  medium: "medium",
  high: "high",
  xhigh: "high",
  max: "high",
};

interface CompletionBody {
  choices?: {
    message?: {
      content?: string | null;
      refusal?: string | null;
      tool_calls?: ToolCall[];
      reasoning_content?: string | null;
      reasoning?: string | null;
      reasoning_details?: unknown;
    };
    finish_reason?: string | null;
  }[];
  // The upstream OpenRouter chose.
  provider?: string;
  usage?: {
    prompt_tokens?: number;
    completion_tokens?: number;
    cost?: number;
    prompt_tokens_details?: { cached_tokens?: number };
    // DeepSeek's own name for cached input.
    prompt_cache_hit_tokens?: number;
    completion_tokens_details?: { reasoning_tokens?: number };
  };
  error?: {
    code?: number | string;
    message?: string;
    metadata?: { raw?: string };
  };
}

const textOf = (details: unknown[]): string =>
  details
    .map((d) =>
      typeof d === "object" && d !== null && "text" in d
        ? String((d as { text: unknown }).text ?? "")
        : ""
    )
    .join("");

/** A message as Command Code takes it: the model's reasoning goes back in both upstreams' forms. */
const bothForms = (m: Message) => {
  if (m.role !== "assistant") {
    return m;
  }
  const { reasoning_details: reasoning, ...rest } = m;
  if (typeof reasoning === "string") {
    return { ...rest, reasoning_content: reasoning };
  }
  if (Array.isArray(reasoning)) {
    return {
      ...rest,
      reasoning_details: reasoning,
      reasoning_content: textOf(reasoning),
    };
  }
  return rest;
};

/** The reply's reasoning as it came: OpenRouter's details, else DeepSeek's text. */
const reasoningOf = (
  message: NonNullable<
    NonNullable<CompletionBody["choices"]>[number]["message"]
  >
): unknown => {
  const details = message.reasoning_details;
  if (Array.isArray(details) ? details.length > 0 : details) {
    return details;
  }
  return message.reasoning_content || message.reasoning || undefined;
};

const usageOf = (
  options: ChatOptions,
  model: string,
  body: CompletionBody,
  at: Date
): Usage => {
  const u = body.usage ?? {};
  const cached =
    u.prompt_tokens_details?.cached_tokens ?? u.prompt_cache_hit_tokens ?? 0;
  const input = Math.max(0, (u.prompt_tokens ?? 0) - cached);
  const output = u.completion_tokens ?? 0;
  const rule = catalogueModel(options.provider, model)?.price;
  const priced = rule
    ? costOf(rule, { input, cached, written: 0, output }, at)
    : 0;
  return {
    inputTokens: input,
    cachedTokens: cached,
    outputTokens: output,
    reasoningTokens: u.completion_tokens_details?.reasoning_tokens ?? 0,
    costUsd: options.reportsCost ? (u.cost ?? priced) : priced,
  };
};

const replyOf = (
  options: ChatOptions,
  model: string,
  body: CompletionBody,
  at: Date,
  latencyMs: number
): ModelReply => {
  const choice = body.choices?.[0];
  const message = choice?.message ?? {};
  if (message.refusal || choice?.finish_reason === "content_filter") {
    throw new RefusalError(message.refusal ?? "The output was filtered");
  }
  const reasoning = reasoningOf(message);
  return {
    message: {
      role: "assistant",
      content: message.content ?? "",
      ...(message.tool_calls?.length ? { tool_calls: message.tool_calls } : {}),
      ...(reasoning ? { reasoning_details: reasoning } : {}),
    },
    finish: choice?.finish_reason ?? null,
    usage: usageOf(options, model, body, at),
    provider: body.provider ?? options.provider,
    latencyMs,
  };
};

/** The fields each dialect adds: how it takes effort, and what it must be told. */
const dialectFields = (
  options: ChatOptions,
  effort: Effort,
  sessionId?: string
): Record<string, unknown> =>
  options.dialect === "openrouter"
    ? {
        reasoning: { effort },
        // Only providers that honour every parameter serve it; the model never changes (D29).
        provider: { require_parameters: true },
        usage: { include: true },
        // The session keeps its cache (owner trial, 20 Oct: Muse hit 11 of 12 turns with it).
        ...(sessionId ? { session_id: sessionId } : {}),
      }
    : { reasoning_effort: COMMANDCODE_EFFORT[effort] };

export const createChatModel = (options: ChatOptions): Model => {
  const now = options.now ?? (() => new Date());
  return async (request) => {
    const body = JSON.stringify({
      model: request.model,
      messages:
        options.dialect === "commandcode"
          ? request.messages.map(bothForms)
          : request.messages,
      ...(request.tools.length > 0
        ? { tools: request.tools, tool_choice: "auto" }
        : {}),
      ...(request.responseFormat
        ? {
            response_format: {
              type: "json_schema",
              json_schema: { ...request.responseFormat, strict: false },
            },
          }
        : {}),
      max_tokens: request.maxTokens,
      ...dialectFields(options, request.effort, request.sessionId),
      ...options.extra,
    });
    const at = now();
    const { answer, latencyMs } = await sendWithRetry<CompletionBody>({
      send: options.fetch ?? fetch,
      url: `${options.baseURL}/v1/chat/completions`,
      init: {
        method: "POST",
        headers: {
          authorization: `Bearer ${options.apiKey}`,
          "content-type": "application/json",
          ...(options.title ? { "x-title": options.title } : {}),
        },
        body,
      },
      timeoutMs: options.timeoutMs,
      failed: (response, reply) => {
        if (response.ok && !reply.error) {
          return null;
        }
        const code = reply.error?.code;
        const status = typeof code === "number" ? code : response.status;
        const detail = reply.error?.metadata?.raw ?? reply.error?.message;
        return new ModelError(
          `${options.provider} ${status}: ${detail ?? response.statusText}`,
          status
        );
      },
    });
    return replyOf(options, request.model, answer, at, latencyMs);
  };
};
