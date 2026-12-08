import type { Tier } from "./tiers";

// One model turn, on whichever provider the job runs on (providers.ts): the conversation so far and
// the tools on offer go out; the model's message, its usage and who served it come back.

export type Effort = "minimal" | "low" | "medium" | "high" | "xhigh" | "max";

// A provider in providers.ts; a string here, so this file stays below the providers it describes.
export type Provider = string;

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
  // The owner's model for each job, by job key (jobs.ts), over the tiers' defaults.
  choices?: Choices;
};

/** Settings by job key ("reader.read"), each over its phase's tier. */
export type Choices = Record<string, Partial<Tier>>;

/** A stage's model client with the owner's choices, which every session's jobs resolve through. */
export const withChoices = (model: Model, choices?: Choices): Model =>
  choices && Object.keys(choices).length > 0
    ? Object.assign((request: ModelRequest) => model(request), { choices })
    : model;
