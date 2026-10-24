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

// Command Code's provider API behind the same Model interface, for a stage whose graph runs on it
// (tiers.ts profiles). Open models answer in the OpenAI Chat Completions format; AI Gateway carries
// the calls as a custom provider, so they are logged like the others. Replies carry no cost, so
// code prices each turn from the published rates: the daily cap counts what it cannot see.
//
// One model is served from more than one upstream: in a probe (24 Oct) DeepSeek's reasoning came
// back as DeepSeek's `reasoning_content` on one call and as OpenRouter's `reasoning_details` on the
// next. Either form is kept and goes back in both, so whichever upstream takes the next turn finds
// the reasoning of the exchange in progress, which DeepSeek requires between tool calls.

export interface CommandCodeOptions {
  apiKey: string;
  // The gateway's custom-commandcode endpoint, or https://api.commandcode.ai/provider.
  baseURL: string;
  fetch?: typeof fetch;
  timeoutMs?: number;
  // The clock that decides peak pricing; tests set it.
  now?: () => Date;
}

interface Price {
  input: number;
  output: number;
  cacheRead: number;
}

// US dollars per million tokens, Command Code's list prices (24 Oct 2026). DeepSeek charges twice
// as much at peak, on weekdays from 01:00 to 04:00 and from 06:00 to 10:00 UTC; the page gives no
// peak rate for cache reads, so they are taken to double too.
const PRICES: Record<string, { base: Price; peak?: Price }> = {
  "deepseek/deepseek-v4.1-flash": {
    base: { input: 0.15, output: 0.6, cacheRead: 0.003 },
    peak: { input: 0.3, output: 1.2, cacheRead: 0.006 },
  },
};
const PER_MILLION = 1_000_000;
const PEAK_HOURS = new Set([1, 2, 3, 6, 7, 8, 9]);
const SATURDAY = 6;

const isPeak = (at: Date): boolean => {
  const day = at.getUTCDay();
  return day !== 0 && day !== SATURDAY && PEAK_HOURS.has(at.getUTCHours());
};

const priceOf = (model: string, at: Date): Price => {
  const prices = PRICES[model];
  if (!prices) {
    // An unpriced model would spend outside the daily cap.
    throw new Error(
      `Command Code model ${model} has no price in commandcode.ts; add it before use`
    );
  }
  return (isPeak(at) ? prices.peak : undefined) ?? prices.base;
};

const EFFORT: Record<Effort, string> = {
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
      reasoning_details?: unknown[];
    };
    finish_reason?: string | null;
  }[];
  usage?: {
    prompt_tokens?: number;
    completion_tokens?: number;
    prompt_tokens_details?: { cached_tokens?: number };
    // DeepSeek's own name for cached input.
    prompt_cache_hit_tokens?: number;
    completion_tokens_details?: { reasoning_tokens?: number };
  };
  error?: { message?: string; type?: string; code?: string | number };
}

const textOf = (details: unknown[]): string =>
  details
    .map((d) =>
      typeof d === "object" && d !== null && "text" in d
        ? String((d as { text: unknown }).text ?? "")
        : ""
    )
    .join("");

/** A message as the API takes it: the model's reasoning goes back in both upstreams' forms. */
const toWire = (m: Message) => {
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
const reasoningOf = (message: {
  reasoning_content?: string | null;
  reasoning?: string | null;
  reasoning_details?: unknown[];
}): unknown =>
  message.reasoning_details?.length
    ? message.reasoning_details
    : message.reasoning_content || message.reasoning || undefined;

const usageOf = (price: Price, body: CompletionBody): Usage => {
  const u = body.usage ?? {};
  const prompt = u.prompt_tokens ?? 0;
  const cached =
    u.prompt_tokens_details?.cached_tokens ?? u.prompt_cache_hit_tokens ?? 0;
  const input = Math.max(0, prompt - cached);
  const output = u.completion_tokens ?? 0;
  return {
    inputTokens: input,
    cachedTokens: cached,
    outputTokens: output,
    reasoningTokens: u.completion_tokens_details?.reasoning_tokens ?? 0,
    costUsd:
      (input * price.input + cached * price.cacheRead + output * price.output) /
      PER_MILLION,
  };
};

const replyOf = (
  price: Price,
  body: CompletionBody,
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
    usage: usageOf(price, body),
    provider: "commandcode",
    latencyMs,
  };
};

const RETRIES = 3;
const BASE_DELAY_MS = 2000;
const DEFAULT_TIMEOUT_MS = 600_000;
const RATE_LIMITED = 429;
const SERVER_ERROR = 500;

const retryable = (status: number) =>
  status === RATE_LIMITED || status >= SERVER_ERROR;

const sleep = (ms: number) =>
  // oxlint-disable-next-line promise/avoid-new -- timers have no promise form in a Worker
  new Promise((resolve) => {
    setTimeout(resolve, ms);
  });

export const createCommandCodeModel = (options: CommandCodeOptions): Model => {
  const send = options.fetch ?? fetch;
  const now = options.now ?? (() => new Date());
  return async (request) => {
    const price = priceOf(request.model, now());
    const body = JSON.stringify({
      model: request.model,
      messages: request.messages.map(toWire),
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
      reasoning_effort: EFFORT[request.effort],
      max_tokens: request.maxTokens,
    });
    for (let attempt = 0; ; attempt += 1) {
      const started = Date.now();
      // oxlint-disable-next-line no-await-in-loop -- retries wait for the previous answer
      const response = await send(`${options.baseURL}/v1/chat/completions`, {
        method: "POST",
        headers: {
          authorization: `Bearer ${options.apiKey}`,
          "content-type": "application/json",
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
        await sleep(BASE_DELAY_MS * 2 ** attempt);
        continue;
      }
      // oxlint-disable-next-line no-await-in-loop -- the body decides whether to retry
      const answer = (await response
        .json()
        .catch(() => ({}))) as CompletionBody;
      if (response.ok && !answer.error) {
        return replyOf(price, answer, Date.now() - started);
      }
      if (!retryable(response.status) || attempt >= RETRIES) {
        throw new ModelError(
          `Command Code ${response.status}: ${answer.error?.message ?? response.statusText}`,
          response.status
        );
      }
      // oxlint-disable-next-line no-await-in-loop -- backoff between attempts
      await sleep(BASE_DELAY_MS * 2 ** attempt);
    }
  };
};
