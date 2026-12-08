// A saved session as a readable transcript, for people and reviewer agents: every message in
// order, each model turn with its record (phase, outcome, tokens, cost, time), reasoning as the
// provider's readable summary (the encrypted part is dropped), tool calls as JSON.
//
// usage: tsx bench/transcript.ts <session.json> <out.md>
import { readFileSync, writeFileSync } from "node:fs";

import type { Message } from "@world-ledger/agents/harness/model";
import type {
  SessionState,
  TurnRecord,
} from "@world-ledger/agents/harness/session";

interface Saved {
  doc?: { title?: string; source?: string };
  state: SessionState;
  turns: TurnRecord[];
}

const readable = (d: { type?: string; summary?: string; text?: string }) => {
  if (d.type === "reasoning.summary" && d.summary) {
    return [d.summary];
  }
  return d.type === "reasoning.text" && d.text ? [d.text] : [];
};

const summaries = (details: unknown): string[] =>
  Array.isArray(details) ? details.flatMap(readable) : [];

const pretty = (args: string): string => {
  try {
    return JSON.stringify(JSON.parse(args), null, 1);
  } catch {
    return args;
  }
};

const renderTurn = (
  m: Extract<Message, { role: "assistant" }>,
  t: TurnRecord | undefined,
  n: number
): string[] => {
  const out = [
    `## Model turn ${t?.n ?? n}: phase ${t?.phase}, ${t?.outcome}, effort ${t?.effort}; in ${t?.usage.inputTokens}+${t?.usage.cachedTokens} cached, out ${t?.usage.outputTokens} (${t?.usage.reasoningTokens} reasoning), $${t?.usage.costUsd.toFixed(5)}, ${Math.round((t?.latencyMs ?? 0) / 1000)}s, finish ${t?.finish}`,
  ];
  if (t && t.errors.length > 0) {
    out.push(`Errors: ${t.errors.join(" | ")}`);
  }
  const thought = summaries(m.reasoning_details);
  if (thought.length > 0) {
    out.push("", "### Reasoning summary", "", thought.join("\n\n"));
  }
  if (m.content) {
    out.push("", "### Text", "", m.content);
  }
  for (const call of m.tool_calls ?? []) {
    out.push(
      "",
      `### Tool call ${call.function.name} (${call.id})`,
      "",
      "```json",
      pretty(call.function.arguments),
      "```"
    );
  }
  out.push("");
  return out;
};

const renderMessage = (m: Message): string[] => {
  if (m.role === "system") {
    return ["## System prompt", "", m.content, ""];
  }
  if (m.role === "user") {
    return ["## User (harness)", "", m.content, ""];
  }
  return m.role === "tool"
    ? [`## Tool answer (${m.tool_call_id})`, "", m.content, ""]
    : [];
};

export const renderTranscript = (saved: Saved): string => {
  const out: string[] = [
    `# Transcript: ${saved.doc?.source ?? ""} — ${saved.doc?.title ?? ""}`,
    `Status: ${saved.state.status} (${saved.state.outcome ?? ""}) · ${saved.state.turns} turns · $${saved.state.usage.costUsd.toFixed(4)}`,
    "",
  ];
  let turn = 0;
  // Turns set aside by fresh phases come first, after the system prompt and the opening.
  const [system, opening, ...rest] = saved.state.messages;
  const all = [
    ...(system ? [system] : []),
    ...(opening ? [opening] : []),
    ...(saved.state.archive ?? []),
    ...rest,
  ];
  for (const m of all) {
    if (m.role === "assistant") {
      out.push(...renderTurn(m, saved.turns[turn], turn + 1));
      turn += 1;
    } else {
      out.push(...renderMessage(m));
    }
  }
  return out.join("\n");
};

const [input, output] = process.argv.slice(2);
if (input && output) {
  const saved = JSON.parse(readFileSync(input, "utf-8")) as Saved;
  const text = renderTranscript(saved);
  writeFileSync(output, text);
  console.log(
    `${output}: ${text.length} chars ≈ ${Math.round(text.length / 4)} tokens`
  );
}
