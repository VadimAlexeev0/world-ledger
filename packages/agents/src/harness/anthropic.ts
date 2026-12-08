import type {
  Effort,
  Message,
  Model,
  ModelReply,
  ToolCall,
  ToolSpec,
  Usage,
} from "./model";
import { ModelError } from "./model-error";
import { RefusalError } from "./refusal-error";

// The Messages API behind the same Model interface, for the tier that runs on Anthropic (the
// auditor), through AI Gateway. Thinking blocks travel as reasoning_details, so a tool loop sends
// them back as the API requires; the conversation prefix is cached automatically.

export interface AnthropicOptions {
  apiKey: string;
  // The gateway's Anthropic endpoint, or https://api.anthropic.com.
  baseURL: string;
  fetch?: typeof fetch;
  timeoutMs?: number;
}

interface Price {
  input: number;
  output: number;
  cacheRead: number;
  cacheWrite: number;
}

// US dollars per million tokens, list prices (20 Oct 2026); the API reports no cost. A cache write
// costs 1.25 times input; a cache read a tenth (a twentieth on Opus 5.5).
const PRICES: Record<string, { base: Price; long?: Price }> = {
  "claude-opus-5-5": {
    base: { input: 4, output: 20, cacheRead: 0.2, cacheWrite: 5 },
  },
  "claude-sonnet-5-5": {
    base: { input: 2, output: 10, cacheRead: 0.1, cacheWrite: 2.5 },
  },
  // Haiku 5.5 is priced by prompt length: past 100k tokens (cache reads and writes included),
  // the whole request costs five times as much.
  "claude-haiku-5-5": {
    base: { input: 0.1, output: 0.5, cacheRead: 0.01, cacheWrite: 0.125 },
    long: { input: 0.5, output: 2.5, cacheRead: 0.05, cacheWrite: 0.625 },
  },
};
const LONG_PROMPT = 100_000;
const FREE: Price = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 };
const PER_MILLION = 1_000_000;

const EFFORT: Record<Effort, string> = {
  minimal: "low",
  low: "low",
  medium: "medium",
  high: "high",
  xhigh: "max",
  max: "max",
};

type Block = Record<string, unknown> & { type: string };
interface Turn {
  role: "user" | "assistant";
  content: Block[];
}

const isWhole = (details: unknown): details is { content: Block[] } =>
  typeof details === "object" &&
  details !== null &&
  Array.isArray((details as { content?: unknown }).content);

const rebuilt = (m: Extract<Message, { role: "assistant" }>): Block[] => [
  ...(m.content ? [{ type: "text", text: m.content }] : []),
  ...(m.tool_calls ?? []).map((c) => ({
    type: "tool_use",
    id: c.id,
    name: c.function.name,
    input: JSON.parse(c.function.arguments || "{}") as unknown,
  })),
];

/**
 * An assistant turn as it goes back: exactly as the API returned it when the reply was kept whole
 * (thinking blocks must come back unchanged and in order), else rebuilt from its parts.
 */
const assistantBlocks = (
  m: Extract<Message, { role: "assistant" }>
): Block[] =>
  isWhole(m.reasoning_details) ? m.reasoning_details.content : rebuilt(m);

/** Messages as the API wants them: alternating turns, tool results inside the user's turn. */
const toTurns = (messages: Message[]): { system: string; turns: Turn[] } => {
  const system: string[] = [];
  const turns: Turn[] = [];
  const add = (role: Turn["role"], blocks: Block[]) => {
    const last = turns.at(-1);
    if (last?.role === role) {
      last.content.push(...blocks);
    } else {
      turns.push({ role, content: blocks });
    }
  };
  let opened = false;
  for (const m of messages) {
    if (m.role === "system") {
      system.push(m.content);
    } else if (m.role === "user") {
      // The first user message is the session's reference material, the same on every turn and,
      // for a judge, across sessions: a cache point after it lets each later call read it back.
      add("user", [
        {
          type: "text",
          text: m.content,
          ...(opened ? {} : { cache_control: { type: "ephemeral" } }),
        },
      ]);
      opened = true;
    } else if (m.role === "tool") {
      add("user", [
        {
          type: "tool_result",
          tool_use_id: m.tool_call_id,
          content: m.content,
        },
      ]);
    } else {
      add("assistant", assistantBlocks(m));
    }
  }
  return { system: system.join("\n\n"), turns };
};

const toolsOf = (tools: ToolSpec[]) =>
  tools.map((t) => ({
    name: t.function.name,
    description: t.function.description,
    input_schema: t.function.parameters,
  }));

interface MessagesBody {
  content?: Block[];
  stop_reason?: string | null;
  usage?: {
    input_tokens?: number;
    output_tokens?: number;
    cache_read_input_tokens?: number;
    cache_creation_input_tokens?: number;
    output_tokens_details?: { thinking_tokens?: number };
  };
  error?: { type?: string; message?: string };
}

const usageOf = (model: string, body: MessagesBody): Usage => {
  const u = body.usage ?? {};
  const input = u.input_tokens ?? 0;
  const cached = u.cache_read_input_tokens ?? 0;
  const written = u.cache_creation_input_tokens ?? 0;
  const output = u.output_tokens ?? 0;
  const prices = PRICES[model];
  const price =
    (input + cached + written > LONG_PROMPT ? prices?.long : undefined) ??
    prices?.base ??
    FREE;
  return {
    inputTokens: input + written,
    cachedTokens: cached,
    outputTokens: output,
    reasoningTokens: u.output_tokens_details?.thinking_tokens ?? 0,
    costUsd:
      (input * price.input +
        cached * price.cacheRead +
        written * price.cacheWrite +
        output * price.output) /
      PER_MILLION,
  };
};

const FINISH: Record<string, string> = {
  end_turn: "stop",
  tool_use: "tool_calls",
  max_tokens: "length",
  refusal: "content_filter",
};

const replyOf = (
  model: string,
  body: MessagesBody,
  latencyMs: number
): ModelReply => {
  if (body.stop_reason === "refusal") {
    throw new RefusalError("The model declined");
  }
  const blocks = body.content ?? [];
  const thinking = blocks.filter(
    (b) => b.type === "thinking" || b.type === "redacted_thinking"
  );
  const toolCalls: ToolCall[] = blocks
    .filter((b) => b.type === "tool_use")
    .map((b) => ({
      id: String(b.id),
      type: "function",
      function: {
        name: String(b.name),
        arguments: JSON.stringify(b.input ?? {}),
      },
    }));
  const text = blocks
    .filter((b) => b.type === "text")
    .map((b) => String(b.text))
    .join("");
  return {
    message: {
      role: "assistant",
      content: text,
      ...(toolCalls.length > 0 ? { tool_calls: toolCalls } : {}),
      // The whole reply, so the next request sends it back exactly as it came.
      ...(thinking.length > 0
        ? { reasoning_details: { content: blocks } }
        : {}),
    },
    finish: FINISH[body.stop_reason ?? ""] ?? body.stop_reason ?? null,
    usage: usageOf(model, body),
    provider: "anthropic",
    latencyMs,
  };
};

const RETRIES = 3;
const BASE_DELAY_MS = 2000;
const DEFAULT_TIMEOUT_MS = 600_000;
const RATE_LIMITED = 429;
const OVERLOADED = 529;
const SERVER_ERROR = 500;

const retryable = (status: number) =>
  status === RATE_LIMITED || status === OVERLOADED || status >= SERVER_ERROR;

const sleep = (ms: number) =>
  // oxlint-disable-next-line promise/avoid-new -- timers have no promise form in a Worker
  new Promise((resolve) => {
    setTimeout(resolve, ms);
  });

export const createAnthropicModel = (options: AnthropicOptions): Model => {
  const send = options.fetch ?? fetch;
  return async (request) => {
    const { system, turns } = toTurns(request.messages);
    const body = JSON.stringify({
      model: request.model,
      max_tokens: request.maxTokens,
      system,
      messages: turns,
      thinking: { type: "adaptive" },
      output_config: {
        effort: EFFORT[request.effort],
        ...(request.responseFormat
          ? {
              format: {
                type: "json_schema",
                schema: request.responseFormat.schema,
              },
            }
          : {}),
      },
      // The whole prefix up to the latest turn is cached and read back on the next.
      cache_control: { type: "ephemeral" },
      ...(request.tools.length > 0
        ? { tools: toolsOf(request.tools), tool_choice: { type: "auto" } }
        : {}),
    });
    for (let attempt = 0; ; attempt += 1) {
      const started = Date.now();
      // oxlint-disable-next-line no-await-in-loop -- retries wait for the previous answer
      const response = await send(`${options.baseURL}/v1/messages`, {
        method: "POST",
        headers: {
          "x-api-key": options.apiKey,
          "anthropic-version": "2023-06-01",
          "content-type": "application/json",
        },
        body,
        signal: AbortSignal.timeout(options.timeoutMs ?? DEFAULT_TIMEOUT_MS),
      });
      // oxlint-disable-next-line no-await-in-loop -- the body decides whether to retry
      const answer = (await response.json().catch(() => ({}))) as MessagesBody;
      if (response.ok && !answer.error) {
        return replyOf(request.model, answer, Date.now() - started);
      }
      if (!retryable(response.status) || attempt >= RETRIES) {
        throw new ModelError(
          `Anthropic ${response.status}: ${answer.error?.message ?? response.statusText}`,
          response.status
        );
      }
      // oxlint-disable-next-line no-await-in-loop -- backoff between attempts
      await sleep(BASE_DELAY_MS * 2 ** attempt);
    }
  };
};
