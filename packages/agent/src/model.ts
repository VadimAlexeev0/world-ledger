import { ModelError } from "./model-error";
import { RefusalError } from "./refusal-error";
import type { TierProfile } from "./tiers";

// One model turn on OpenRouter (through AI Gateway once deployed): the conversation so far and
// the tools on offer go out; the model's message, its usage and who served it come back.

export type Effort = "minimal" | "low" | "medium" | "high" | "xhigh" | "max";

export type Provider = "openrouter" | "anthropic" | "commandcode";

export interface ToolCall {
  id: string;
  type: "function";
  function: { name: string; arguments: string };
}

export type Message =
  | { role: "system"; content: string }
  | { role: "user"; content: string }
  | {
      role: "assistant";
      content: string;
      tool_calls?: ToolCall[];
      // Sent back as received, so a reasoning model continues from its own thinking.
      reasoning_details?: unknown;
    }
  | { role: "tool"; tool_call_id: string; content: string };

export interface ToolSpec {
  type: "function";
  function: {
    name: string;
    description: string;
    parameters: Record<string, unknown>;
  };
}

export interface ModelRequest {
  provider: Provider;
  model: string;
  effort: Effort;
  maxTokens: number;
  messages: Message[];
  tools: ToolSpec[];
  // The session, so the provider keeps its cache for this conversation (owner trial, 20 Oct:
  // Muse's cache hit 11 of 12 turns with it, 8 of 12 without).
  sessionId?: string;
  // An answer as JSON in this shape instead of a tool call.
  responseFormat?: { name: string; schema: Record<string, unknown> };
}

export interface Usage {
  inputTokens: number;
  cachedTokens: number;
  outputTokens: number;
  reasoningTokens: number;
  costUsd: number;
}

export interface ModelReply {
  message: Extract<Message, { role: "assistant" }>;
  // stop, tool_calls, length, content_filter, error.
  finish: string | null;
  usage: Usage;
  provider: string | null;
  latencyMs: number;
}

export type Model = ((request: ModelRequest) => Promise<ModelReply>) & {
  // The tiers this stage runs on other models (tiers.ts): sessions resolve each tier through it.
  profile?: TierProfile;
};

interface CompletionBody {
  choices?: {
    message?: {
      content?: string | null;
      refusal?: string | null;
      tool_calls?: ToolCall[];
      reasoning_details?: unknown;
    };
    finish_reason?: string | null;
  }[];
  provider?: string;
  usage?: {
    prompt_tokens?: number;
    completion_tokens?: number;
    cost?: number;
    prompt_tokens_details?: { cached_tokens?: number };
    completion_tokens_details?: { reasoning_tokens?: number };
  };
  error?: { code?: number; message?: string; metadata?: { raw?: string } };
}

const RETRIES = 3;
const BASE_DELAY_MS = 2000;
const MAX_DELAY_MS = 30_000;
const RATE_LIMITED = 429;
const SERVER_ERROR = 500;
const MS_PER_SECOND = 1000;

const retryable = (status: number) =>
  status === RATE_LIMITED || status >= SERVER_ERROR;

const sleep = (ms: number) =>
  // oxlint-disable-next-line promise/avoid-new -- timers have no promise form in a Worker
  new Promise((resolve) => {
    setTimeout(resolve, ms);
  });

const delayOf = (response: Response | null, attempt: number) => {
  const after = Number(response?.headers.get("retry-after"));
  return Number.isFinite(after) && after > 0
    ? Math.min(MAX_DELAY_MS, after * MS_PER_SECOND)
    : Math.min(MAX_DELAY_MS, BASE_DELAY_MS * 2 ** attempt);
};

const usageOf = (body: CompletionBody): Usage => {
  const cached = body.usage?.prompt_tokens_details?.cached_tokens ?? 0;
  return {
    inputTokens: Math.max(0, (body.usage?.prompt_tokens ?? 0) - cached),
    cachedTokens: cached,
    outputTokens: body.usage?.completion_tokens ?? 0,
    reasoningTokens:
      body.usage?.completion_tokens_details?.reasoning_tokens ?? 0,
    costUsd: body.usage?.cost ?? 0,
  };
};

const replyOf = (body: CompletionBody, latencyMs: number): ModelReply => {
  const choice = body.choices?.[0];
  const message = choice?.message ?? {};
  if (message.refusal || choice?.finish_reason === "content_filter") {
    throw new RefusalError(message.refusal ?? "The output was filtered");
  }
  return {
    message: {
      role: "assistant",
      content: message.content ?? "",
      ...(message.tool_calls?.length ? { tool_calls: message.tool_calls } : {}),
      ...(message.reasoning_details
        ? { reasoning_details: message.reasoning_details }
        : {}),
    },
    finish: choice?.finish_reason ?? null,
    usage: usageOf(body),
    provider: body.provider ?? null,
    latencyMs,
  };
};

export interface ModelOptions {
  apiKey: string;
  // https://openrouter.ai/api, or the gateway's OpenRouter endpoint.
  baseURL: string;
  fetch?: typeof fetch;
  timeoutMs?: number;
  // Shown in OpenRouter's activity log.
  title?: string;
  // More request fields, for trials: plugins, provider preferences.
  extra?: Record<string, unknown>;
}

const DEFAULT_TIMEOUT_MS = 600_000;

export const createModel = (options: ModelOptions): Model => {
  const send = options.fetch ?? fetch;
  return async (request) => {
    const body = JSON.stringify({
      model: request.model,
      messages: request.messages,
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
      reasoning: { effort: request.effort },
      max_tokens: request.maxTokens,
      // Only providers that honour every parameter serve it; the model never changes (D29).
      provider: { require_parameters: true },
      usage: { include: true },
      ...(request.sessionId ? { session_id: request.sessionId } : {}),
      ...options.extra,
    });
    for (let attempt = 0; ; attempt += 1) {
      const started = Date.now();
      // oxlint-disable-next-line no-await-in-loop -- retries wait for the previous answer
      const response = await send(`${options.baseURL}/v1/chat/completions`, {
        method: "POST",
        headers: {
          authorization: `Bearer ${options.apiKey}`,
          "content-type": "application/json",
          ...(options.title ? { "x-title": options.title } : {}),
        },
        body,
        signal: AbortSignal.timeout(options.timeoutMs ?? DEFAULT_TIMEOUT_MS),
      }).catch((error: unknown) => {
        // A dropped connection is tried again; a timeout is not, it already waited its fill.
        if (error instanceof TypeError && attempt < RETRIES) {
          return null;
        }
        throw error;
      });
      if (!response) {
        // oxlint-disable-next-line no-await-in-loop -- backoff between attempts
        await sleep(delayOf(null, attempt));
        continue;
      }
      // oxlint-disable-next-line no-await-in-loop -- the body decides whether to retry
      const answer = (await response
        .json()
        .catch(() => ({}))) as CompletionBody;
      if (response.ok && !answer.error) {
        return replyOf(answer, Date.now() - started);
      }
      const status = answer.error?.code ?? response.status;
      if (!retryable(status) || attempt >= RETRIES) {
        const detail = answer.error?.metadata?.raw ?? answer.error?.message;
        throw new ModelError(
          `OpenRouter ${status}: ${detail ?? response.statusText}`,
          status
        );
      }
      // oxlint-disable-next-line no-await-in-loop -- backoff between attempts
      await sleep(delayOf(response, attempt));
    }
  };
};

/** A stage's model client with its tier profile, which every session's tiers resolve through. */
export const withProfile = (model: Model, profile?: TierProfile): Model =>
  profile
    ? Object.assign((request: ModelRequest) => model(request), { profile })
    : model;

/** One model function over several providers: each request goes to its tier's provider. */
export const routeModels =
  (models: Partial<Record<Provider, Model>>): Model =>
  (request) => {
    const model = models[request.provider];
    if (!model) {
      throw new Error(`no model client for ${request.provider}`);
    }
    return model(request);
  };
