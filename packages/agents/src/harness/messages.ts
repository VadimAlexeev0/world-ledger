import { catalogueModel, costOf } from "./catalogue";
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
import { sendWithRetry } from "./retry";

// Anthropic's Messages API behind the Model interface, for every provider that speaks it:
// Anthropic itself, and Command Code for Claude. Thinking blocks travel as reasoning_details, so a
// tool loop sends them back as the API requires; the conversation prefix is cached automatically.
// Replies carry no cost, so turns are priced from the catalogue.

/** How the provider takes the key: Anthropic's header, or a bearer token. */
export type MessagesAuth = "x-api-key" | "bearer";

export interface MessagesOptions {
  provider: string;
  auth: MessagesAuth;
  apiKey: string;
  // The provider's endpoint, through the gateway or direct, without /v1.
  baseURL: string;
  fetch?: typeof fetch;
  timeoutMs?: number;
  now?: () => Date;
}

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

const usageOf = (
  provider: string,
  model: string,
  body: MessagesBody,
  at: Date
): Usage => {
  const u = body.usage ?? {};
  const input = u.input_tokens ?? 0;
  const cached = u.cache_read_input_tokens ?? 0;
  const written = u.cache_creation_input_tokens ?? 0;
  const output = u.output_tokens ?? 0;
  const rule = catalogueModel(provider, model)?.price;
  return {
    inputTokens: input + written,
    cachedTokens: cached,
    outputTokens: output,
    reasoningTokens: u.output_tokens_details?.thinking_tokens ?? 0,
    costUsd: rule ? costOf(rule, { input, cached, written, output }, at) : 0,
  };
};

const FINISH: Record<string, string> = {
  end_turn: "stop",
  tool_use: "tool_calls",
  max_tokens: "length",
  refusal: "content_filter",
};

const replyOf = (
  options: MessagesOptions,
  model: string,
  body: MessagesBody,
  at: Date,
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
    usage: usageOf(options.provider, model, body, at),
    provider: options.provider,
    latencyMs,
  };
};

export const createMessagesModel = (options: MessagesOptions): Model => {
  const now = options.now ?? (() => new Date());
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
    const at = now();
    const { answer, latencyMs } = await sendWithRetry<MessagesBody>({
      send: options.fetch ?? fetch,
      url: `${options.baseURL}/v1/messages`,
      init: {
        method: "POST",
        headers: {
          ...(options.auth === "bearer"
            ? { authorization: `Bearer ${options.apiKey}` }
            : { "x-api-key": options.apiKey }),
          "anthropic-version": "2023-06-01",
          "content-type": "application/json",
        },
        body,
      },
      timeoutMs: options.timeoutMs,
      failed: (response, reply) =>
        response.ok && !reply.error
          ? null
          : new ModelError(
              `${options.provider} ${response.status}: ${reply.error?.message ?? response.statusText}`,
              response.status
            ),
    });
    return replyOf(options, request.model, answer, at, latencyMs);
  };
};
