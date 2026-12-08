import type { Agent, SessionStatus } from "@world-ledger/domain/vocabulary";
import type { z } from "zod";

import { parseLooseJson } from "./loose-json";
import type { Message, Model, ModelReply, ToolCall, Usage } from "./model";
import { protocolOf } from "./providers";
import { RefusalError } from "./refusal-error";
import { tiers } from "./tiers";
import type { Tier, TierName } from "./tiers";
import { describeIssues, toolSpec } from "./tools";
import type { ReadTool, SubmitTool, Verdict } from "./tools";

// A session is one conversation (architecture.md §5). It runs as phases; each ends when its submit
// tool accepts a submission. The state is plain JSON and moves one model turn at a time, so a
// Workflow step can run one turn and a trial script can run them all.

export interface Phase<Ctx> {
  name: string;
  tier: TierName;
  // The phase's instructions, appended when it starts; earlier phases' results are in `results`.
  // What the model is shown and must be remembered across steps goes in `memory`.
  enter: (
    ctx: Ctx,
    results: Record<string, unknown>,
    memory: Memory
  ) => Promise<string>;
  read?: ReadTool<Ctx>[];
  submit: SubmitTool<Ctx>;
  // Starts from the opening alone: earlier turns are set aside, so the phase sees what its
  // instructions give it and nothing it no longer needs. Keeps prompts short (and under a
  // provider's long-prompt price), while the system prompt, tools and opening stay cached.
  fresh?: boolean;
  // What the phase leaves when its submissions keep being rejected, instead of failing the
  // session: a self-check that cannot express its fixes keeps the record it was checking.
  giveUp?: (
    results: Record<string, unknown>,
    errors: string[],
    memory: Memory
  ) => unknown;
}

export interface AgentSpec<Ctx> {
  agent: Agent;
  // Stable across sessions, so the prefix caches.
  system: string;
  // The subject and its reference material: the second message, stable for the session.
  opening: (ctx: Ctx, memory: Memory) => Promise<string>;
  phases: Phase<Ctx>[];
  maxTurns: number;
  // Rejected submissions in one phase before the session gives up.
  maxRejections: number;
}

// What a session keeps beside its messages: what the model was shown, so a later step that
// rebuilds the context from the subject still checks against the same candidates.
export type Memory = Record<string, unknown>;

export interface SessionState {
  // Sent with every turn, so the provider keeps its cache for this conversation.
  id: string;
  messages: Message[];
  // Turns set aside when a fresh phase began, kept for the transcript.
  archive: Message[];
  memory: Memory;
  phase: number;
  entered: boolean;
  results: Record<string, unknown>;
  turns: number;
  rejections: number;
  nudges: number;
  usage: Usage;
  status: SessionStatus;
  outcome: string | null;
}

export type TurnOutcome =
  | "read"
  | "part"
  | "accepted"
  | "rejected"
  | "nudged"
  | "truncated";

export interface TurnRecord {
  n: number;
  phase: string;
  model: string;
  effort: string;
  provider: string | null;
  usage: Usage;
  latencyMs: number;
  finish: string | null;
  outcome: TurnOutcome;
  errors: string[];
}

const ZERO: Usage = {
  inputTokens: 0,
  cachedTokens: 0,
  outputTokens: 0,
  reasoningTokens: 0,
  costUsd: 0,
};

const MAX_NUDGES = 2;
// The system prompt and the opening: what every phase keeps.
const OPENING = 2;

export const newSession = (id: string = crypto.randomUUID()): SessionState => ({
  id,
  messages: [],
  archive: [],
  memory: {},
  phase: 0,
  entered: false,
  results: {},
  turns: 0,
  rejections: 0,
  nudges: 0,
  usage: ZERO,
  status: "running",
  outcome: null,
});

const addUsage = (a: Usage, b: Usage): Usage => ({
  inputTokens: a.inputTokens + b.inputTokens,
  cachedTokens: a.cachedTokens + b.cachedTokens,
  outputTokens: a.outputTokens + b.outputTokens,
  reasoningTokens: a.reasoningTokens + b.reasoningTokens,
  costUsd: a.costUsd + b.costUsd,
});

const parseArguments = (
  call: ToolCall
): { ok: true; value: unknown } | { ok: false; error: string } => {
  const value = parseLooseJson(call.function.arguments || "{}");
  return value === undefined
    ? {
        ok: false,
        error: `The arguments to ${call.function.name} are not valid JSON. Send one JSON object.`,
      }
    : { ok: true, value };
};

interface Answered {
  messages: Message[];
  verdict: Verdict | null;
  errors: string[];
}

const rejection = (tool: string, errors: string[]) =>
  `Rejected. Fix these and call ${tool} again with the whole submission:\n${errors.map((e) => `- ${e}`).join("\n")}`;

interface CallAnswer {
  content: string;
  verdict: Verdict | null;
  errors: string[];
}

const JSON_TEXT = /^\s*[{[]/u;

/** Any string that is a JSON object or array, parsed, at any depth. */
const revive = (v: unknown): unknown => {
  if (typeof v === "string" && JSON_TEXT.test(v)) {
    const parsed = parseLooseJson(v);
    return parsed === undefined ? v : revive(parsed);
  }
  if (Array.isArray(v)) {
    return v.map(revive);
  }
  if (v && typeof v === "object") {
    return Object.fromEntries(
      Object.entries(v).map(([k, x]) => [k, revive(x)])
    );
  }
  return v;
};

/**
 * GLM-5.3 Flash sometimes sends the rest of a submission inside one field's string: `{"blocks":
 * "[…], \"title\": \"…\", …}"` (go-live trial, 8 Dec 2026: four times in a row for one story). Read
 * as `{"blocks": …`, the string is the whole submission; its fields are lifted to the top level.
 */
const unspill = (value: unknown): unknown => {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return value;
  }
  const lifted: Record<string, unknown> = { ...value };
  for (const [k, v] of Object.entries(value)) {
    if (
      typeof v === "string" &&
      JSON_TEXT.test(v) &&
      parseLooseJson(v) === undefined
    ) {
      const whole = parseLooseJson(`{${JSON.stringify(k)}: ${v}`);
      if (whole && typeof whole === "object" && !Array.isArray(whole)) {
        Object.assign(lifted, whole);
      }
    }
  }
  return lifted;
};

// Names a model wraps a whole submission in. No tool's schema has a field by these names.
const WRAPPERS: ReadonlySet<string> = new Set([
  "arguments",
  "args",
  "input",
  "parameters",
  "params",
]);

/**
 * DeepSeek V4.1 Flash sometimes sends a submission inside one more object: `{"arguments": {"done":
 * true, "judgements": […]}}` (8 Dec 2026, 22:03: a story editor sent it 16 times and spent its
 * turns). A schema whose fields all have defaults reads that as an empty submission, so a lone
 * wrapper is opened first, sent as an object or as JSON text.
 */
const unwrap = (value: unknown): unknown => {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return value;
  }
  const entries = Object.entries(value);
  const [only] = entries;
  if (entries.length !== 1 || !only || !WRAPPERS.has(only[0])) {
    return value;
  }
  const inner = typeof only[1] === "string" ? parseLooseJson(only[1]) : only[1];
  return inner && typeof inner === "object" && !Array.isArray(inner)
    ? inner
    : value;
};

/** Top-level fields sent as JSON text that does not parse, even with its brackets balanced. */
const unparsedFields = (value: unknown): string[] =>
  value && typeof value === "object" && !Array.isArray(value)
    ? Object.entries(value).flatMap(([k, v]) =>
        typeof v === "string" &&
        JSON_TEXT.test(v) &&
        parseLooseJson(v) === undefined
          ? [
              `${k} was sent as a string of JSON that does not parse; send it as an array or object itself, not inside quotes`,
            ]
          : []
      )
    : [];

type Lenient =
  | { success: true; data: unknown }
  | { success: false; errors: string[] };

/**
 * Models sometimes send a nested object as a JSON string. When a submission fails its schema, any
 * string that is a JSON object or array is parsed and the submission checked again; if that fails
 * too, its errors are the ones reported, since they are what the model must fix (Muse was told
 * "expected array, received string" about arrays that parsed but held a bad item).
 */
const parseLenient = (
  schema: z.ZodType,
  sent: unknown,
  prepare: (v: unknown) => unknown = (v) => v
): Lenient => {
  const value = unwrap(sent);
  const first = schema.safeParse(prepare(value));
  if (first.success) {
    return { success: true, data: first.data };
  }
  const revived = revive(unspill(value));
  const changed = JSON.stringify(revived) !== JSON.stringify(value);
  const second = changed ? schema.safeParse(prepare(revived)) : first;
  if (second.success) {
    return { success: true, data: second.data };
  }
  return {
    success: false,
    errors: [...unparsedFields(value), ...describeIssues(second.error)],
  };
};

const answerRead = async <Ctx>(
  tool: ReadTool<Ctx>,
  value: unknown,
  ctx: Ctx,
  memory: Memory
): Promise<CallAnswer> => {
  const input = parseLenient(tool.schema, value);
  if (!input.success) {
    const content = `Invalid input for ${tool.name}: ${input.errors.join("; ")}`;
    return { content, verdict: null, errors: [content] };
  }
  const content = await tool
    .run(input.data as never, ctx, memory)
    .catch((error: unknown) => `${tool.name} failed: ${String(error)}`);
  return { content, verdict: null, errors: [] };
};

const answerSubmit = async <Ctx>(
  tool: SubmitTool<Ctx>,
  value: unknown,
  ctx: Ctx,
  results: Record<string, unknown>,
  memory: Memory
): Promise<CallAnswer> => {
  const input = parseLenient(tool.schema, value, tool.prepare);
  const verdict: Verdict = input.success
    ? await tool.check(input.data as never, ctx, results, memory)
    : { ok: false, errors: input.errors };
  if (verdict.ok) {
    const content = verdict.note ? `Accepted. ${verdict.note}` : "Accepted.";
    return { content, verdict, errors: [] };
  }
  return {
    content: rejection(tool.name, verdict.errors),
    verdict,
    errors: verdict.errors,
  };
};

/** One tool call answered: a read runs, a first submission is checked, anything else is refused. */
const answerCall = <Ctx>(
  phase: Phase<Ctx>,
  call: ToolCall,
  ctx: Ctx,
  results: Record<string, unknown>,
  memory: Memory,
  submitted: boolean
): Promise<CallAnswer> => {
  const { name } = call.function;
  const parsed = parseArguments(call);
  if (!parsed.ok) {
    return Promise.resolve({
      content: parsed.error,
      verdict: null,
      errors: [parsed.error],
    });
  }
  const read = phase.read?.find((tool) => tool.name === name);
  if (read) {
    return answerRead(read, parsed.value, ctx, memory);
  }
  if (name === phase.submit.name) {
    return submitted
      ? Promise.resolve({
          content: "Ignored: one submission per turn.",
          verdict: null,
          errors: [],
        })
      : answerSubmit(phase.submit, parsed.value, ctx, results, memory);
  }
  const tools = [...(phase.read ?? []), phase.submit].map((t) => t.name);
  const content = `${name} is not for the ${phase.name} phase; in this phase use ${tools.join(", ")}.`;
  return Promise.resolve({ content, verdict: null, errors: [content] });
};

/** Every tool call answered, in the order the model made them. */
const answerCalls = async <Ctx>(
  phase: Phase<Ctx>,
  calls: ToolCall[],
  ctx: Ctx,
  results: Record<string, unknown>,
  memory: Memory
): Promise<Answered> => {
  const answered: Answered = { messages: [], verdict: null, errors: [] };
  for (const call of calls) {
    // oxlint-disable-next-line no-await-in-loop -- reads note what they showed in memory, in order
    const answer = await answerCall(
      phase,
      call,
      ctx,
      results,
      memory,
      answered.verdict !== null
    );
    answered.verdict ??= answer.verdict;
    answered.errors.push(...answer.errors);
    answered.messages.push({
      role: "tool",
      tool_call_id: call.id,
      content: answer.content,
    });
  }
  return answered;
};

/**
 * The conversation as sent: a model's reasoning goes back only within the exchange in progress
 * (since the last user message), where it continues a chain of tool calls. Earlier reasoning
 * would be resent every turn at full input price for nothing: one read phase's reasoning ran to
 * 176 KB on the first trial.
 */
export const forSending = (
  messages: Message[],
  keep: "none" | "exchange" | "all" = "exchange"
): Message[] => {
  if (keep === "all") {
    return messages;
  }
  const lastUser =
    keep === "none"
      ? messages.length
      : messages.findLastIndex((m) => m.role === "user");
  return messages.map((m, i) => {
    if (i > lastUser || m.role !== "assistant" || !m.reasoning_details) {
      return m;
    }
    const { reasoning_details: _dropped, ...rest } = m;
    return rest;
  });
};

const stop = (
  state: SessionState,
  status: SessionStatus,
  outcome: string
): SessionState => ({ ...state, status, outcome });

const overBudget = <Ctx>(
  spec: AgentSpec<Ctx>,
  state: SessionState
): SessionState =>
  state.status === "running" && state.turns >= spec.maxTurns
    ? stop(state, "failed", `turn budget of ${spec.maxTurns} spent`)
    : state;

/** A turn that produced nothing usable: the model is told why, and a session that keeps at it ends. */
const nudge = (
  state: SessionState,
  messages: Message[],
  content: string,
  failure: string
): SessionState => {
  const next: SessionState = {
    ...state,
    messages: [...messages, { role: "user", content }],
    nudges: state.nudges + 1,
  };
  return next.nudges > MAX_NUDGES ? stop(next, "failed", failure) : next;
};

/** Where the session stands once the turn's submission, if any, has been judged. */
const settle = <Ctx>(
  spec: AgentSpec<Ctx>,
  phase: Phase<Ctx>,
  state: SessionState,
  answered: Answered
): { state: SessionState; outcome: TurnOutcome } => {
  const { verdict } = answered;
  if (!verdict) {
    return { state, outcome: "read" };
  }
  if (!verdict.ok) {
    const rejected = { ...state, rejections: state.rejections + 1 };
    if (rejected.rejections > spec.maxRejections && phase.giveUp) {
      return settle(spec, phase, rejected, {
        ...answered,
        verdict: {
          ok: true,
          result: phase.giveUp(state.results, answered.errors, state.memory),
        },
      });
    }
    return {
      state:
        rejected.rejections > spec.maxRejections
          ? stop(
              rejected,
              "failed",
              `${phase.name} rejected ${rejected.rejections} times: ${answered.errors.slice(0, 3).join("; ")}`
            )
          : rejected,
      outcome: "rejected",
    };
  }
  const kept: SessionState = {
    ...state,
    results: { ...state.results, [phase.name]: verdict.result },
    rejections: 0,
    nudges: 0,
  };
  if (verdict.more) {
    return { state: kept, outcome: "part" };
  }
  const next: SessionState = { ...kept, phase: kept.phase + 1, entered: false };
  if (verdict.stop) {
    return {
      state: stop(next, verdict.stop.status, verdict.stop.outcome),
      outcome: "accepted",
    };
  }
  return {
    state: next.phase >= spec.phases.length ? stop(next, "done", "done") : next,
    outcome: "accepted",
  };
};

/**
 * Every tool of every phase, offered on every turn: a tool list that changes between requests
 * breaks the provider's prompt cache (tools come first in it), and on Anthropic it invalidates the
 * thinking carried in the conversation. Code answers a call to another phase's tool with the tools
 * this phase takes.
 */
const sessionTools = <Ctx>(spec: AgentSpec<Ctx>) => {
  const seen = new Set<string>();
  return spec.phases
    .flatMap((p) => [...(p.read ?? []), p.submit])
    .filter((t) => {
      const fresh = !seen.has(t.name);
      seen.add(t.name);
      return fresh;
    })
    .map(toolSpec);
};

/** A structured answer read as a call to the submit tool. */
const asCall = (name: string, content: string): ToolCall[] =>
  content.trim()
    ? [
        {
          id: "structured",
          type: "function",
          function: { name, arguments: content },
        },
      ]
    : [];

/** One model turn: the conversation as it is sent, every tool of the session, the tier's settings. */
const callModel = <Ctx>(
  model: Model,
  turn: {
    spec: AgentSpec<Ctx>;
    phase: Phase<Ctx>;
    tier: Tier;
    messages: Message[];
    sessionId: string;
    structured: boolean;
    reasoning: RunOptions["reasoning"];
  }
): Promise<ModelReply> => {
  const { spec, phase, tier, structured } = turn;
  // Anthropic's models keep their thinking across the conversation and must get it back unchanged;
  // Muse's reasoning is resent only within the exchange in progress (it runs to hundreds of KB).
  const reasoning =
    turn.reasoning ??
    (protocolOf(tier.provider, tier.model) === "messages" ? "all" : "exchange");
  return model({
    provider: tier.provider,
    model: tier.model,
    effort: tier.effort,
    maxTokens: tier.maxTokens,
    messages: forSending(turn.messages, reasoning),
    tools: sessionTools(spec),
    sessionId: turn.sessionId,
    ...(structured
      ? {
          responseFormat: {
            name: phase.submit.name,
            schema: toolSpec(phase.submit).function.parameters,
          },
        }
      : {}),
  });
};

/** Switches for trials that compare harness settings; production runs with none. */
export interface RunOptions {
  // Tier settings by phase name, over the phase's own tier.
  tiers?: Record<string, Partial<Tier>>;
  // Which reasoning goes back to the model: none, the exchange in progress (the default), or all.
  reasoning?: "none" | "exchange" | "all";
  // Phases without lookups answer as JSON in the submit tool's shape instead of calling it.
  structured?: boolean;
}

/** The conversation up to the model's turn: the opening on the first turn, a phase's instructions on its first. */
const prepare = async <Ctx>(
  spec: AgentSpec<Ctx>,
  phase: Phase<Ctx>,
  current: SessionState,
  ctx: Ctx,
  memory: Memory
): Promise<{ messages: Message[]; archived: Message[] }> => {
  let messages = [...current.messages];
  let archived: Message[] = [];
  if (messages.length === 0) {
    messages.push(
      { role: "system", content: spec.system },
      { role: "user", content: await spec.opening(ctx, memory) }
    );
  }
  if (!current.entered) {
    if (phase.fresh && messages.length > OPENING) {
      archived = messages.slice(OPENING);
      messages = messages.slice(0, OPENING);
    }
    messages.push({
      role: "user",
      content: await phase.enter(ctx, current.results, memory),
    });
  }
  return { messages, archived };
};

/**
 * Moves the session on by one model turn. Returns the new state and the turn's record; a session
 * that is no longer running is returned as it is. A refusal ends the session failed.
 */
export const advance = async <Ctx>(
  spec: AgentSpec<Ctx>,
  current: SessionState,
  ctx: Ctx,
  model: Model,
  options: RunOptions = {}
): Promise<{ state: SessionState; turn: TurnRecord | null }> => {
  const phase = spec.phases[current.phase];
  if (current.status !== "running" || !phase) {
    return {
      state:
        current.status === "running" ? stop(current, "done", "done") : current,
      turn: null,
    };
  }
  const memory = structuredClone(current.memory);
  const { messages, archived } = await prepare(
    spec,
    phase,
    current,
    ctx,
    memory
  );
  const tier: Tier = {
    ...tiers[phase.tier],
    // The owner's model for this job (jobs.ts), keyed as jobKey keys it.
    ...model.choices?.[`${spec.agent}.${phase.name}`],
    ...options.tiers?.[phase.name],
  };
  const structured = options.structured === true && !phase.read?.length;
  const reply = await callModel(model, {
    spec,
    phase,
    tier,
    messages,
    sessionId: current.id,
    structured,
    reasoning: options.reasoning,
  }).catch((error: unknown) => {
    if (error instanceof RefusalError) {
      return error;
    }
    throw error;
  });
  if (reply instanceof RefusalError) {
    return {
      state: stop(
        {
          ...current,
          archive: [...(current.archive ?? []), ...archived],
          messages,
          memory,
        },
        "failed",
        `refused: ${reply.message}`
      ),
      turn: null,
    };
  }
  const record = (outcome: TurnOutcome, errors: string[] = []): TurnRecord => ({
    n: current.turns + 1,
    phase: phase.name,
    model: tier.model,
    effort: tier.effort,
    provider: reply.provider,
    usage: reply.usage,
    latencyMs: reply.latencyMs,
    finish: reply.finish,
    outcome,
    errors,
  });
  const base: SessionState = {
    ...current,
    archive: [...(current.archive ?? []), ...archived],
    memory,
    messages: [...messages, reply.message],
    entered: true,
    turns: current.turns + 1,
    usage: addUsage(current.usage, reply.usage),
  };
  if (reply.finish === "length") {
    // A cut-off answer is never half-used, and thinking less would cost quality: the model is told
    // to answer in smaller parts and carries on from what was accepted.
    const state = nudge(
      base,
      messages,
      `Your last answer was too long and was cut off, so none of it was read. Submit in smaller parts with ${phase.submit.name}, carrying on from what was accepted.`,
      "answers kept being cut off"
    );
    return { state: overBudget(spec, state), turn: record("truncated") };
  }
  const calls =
    reply.message.tool_calls ??
    (structured ? asCall(phase.submit.name, reply.message.content) : []);
  if (calls.length === 0) {
    const state = nudge(
      base,
      base.messages,
      `Call ${phase.submit.name} with your answer; text outside a tool call is not read.`,
      "the model stopped calling tools"
    );
    return { state: overBudget(spec, state), turn: record("nudged") };
  }
  const answered = await answerCalls(phase, calls, ctx, base.results, memory);
  if (structured && !reply.message.tool_calls) {
    // No tool was called, so the verdict goes back as the next user message.
    answered.messages = answered.messages.map((m) =>
      m.role === "tool" ? { role: "user", content: m.content } : m
    );
  }
  const settled = settle(
    spec,
    phase,
    {
      ...base,
      messages: [...base.messages, ...answered.messages],
    },
    answered
  );
  return {
    state: overBudget(spec, settled.state),
    turn: record(settled.outcome, answered.errors),
  };
};

/** Runs a session to its end in one process: trials and tests. Each turn goes to `onTurn`. */
export const runSession = async <Ctx>(
  spec: AgentSpec<Ctx>,
  ctx: Ctx,
  model: Model,
  onTurn?: (turn: TurnRecord, state: SessionState) => void | Promise<void>,
  options: RunOptions = {}
): Promise<SessionState> => {
  let state = newSession();
  while (state.status === "running") {
    // oxlint-disable-next-line no-await-in-loop -- each turn continues the conversation
    const next = await advance(spec, state, ctx, model, options);
    ({ state } = next);
    if (next.turn) {
      // oxlint-disable-next-line no-await-in-loop -- the caller records turns in order
      await onTurn?.(next.turn, state);
    }
  }
  return state;
};
