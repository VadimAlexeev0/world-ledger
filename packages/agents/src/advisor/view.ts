import { z } from "zod";

import type { Message } from "../harness/model";

// What the advisor reads (PLAYGROUND-PLAN.md §3.4): a column's outputs and an agent's transcript,
// as text a model reads easily. Editions become their sentences with what each cites and how its
// check went; a filing stays JSON, which is how the reader wrote it. Long reads are cut, and say so.

export type TunedAgent = "reader" | "storyEditor" | "entityEditor";

export const AGENT_NAMES: Record<TunedAgent, string> = {
  reader: "the reader",
  storyEditor: "the story editor",
  entityEditor: "the entity editor",
};

// The agent's name in a column's sessions.
export const SESSION_AGENT: Record<TunedAgent, string> = {
  reader: "reader",
  storyEditor: "story_editor",
  entityEditor: "entity_editor",
};

const MAX_OUTPUTS = 90_000;
const MAX_MESSAGE = 6000;
const MAX_TRANSCRIPT = 60_000;

const cut = (text: string, max: number) =>
  text.length > max
    ? `${text.slice(0, max)}\n[… cut at ${max.toLocaleString("en-GB")} of ${text.length.toLocaleString("en-GB")} characters]`
    : text;

const sentenceSchema = z.object({
  text: z.string(),
  cites: z.array(z.string()).default([]),
  check: z
    .object({ status: z.string(), reason: z.string().optional() })
    .optional(),
});
type Sentence = z.infer<typeof sentenceSchema>;

const bodySchema = z.object({
  title: z.string().optional(),
  standfirst: z.array(sentenceSchema).default([]),
  blocks: z
    .array(
      z.object({
        kind: z.string(),
        title: z.string().nullable().optional(),
        sentences: z.array(sentenceSchema).default([]),
      })
    )
    .default([]),
  profile: z.array(sentenceSchema).default([]),
  description: z.string().nullable().optional(),
});

const writtenSchema = z.object({
  id: z.string(),
  name: z.string().nullable(),
  edition: z
    .object({ revision: z.number().optional(), body: z.unknown() })
    .nullable(),
});

const outputsSchema = z.object({
  receipt: z.unknown().optional(),
  filed: z.unknown().optional(),
  stories: z.array(writtenSchema).default([]),
  entities: z.array(writtenSchema).default([]),
});

const sentenceLine = (s: Sentence) => {
  const cites = s.cites.length > 0 ? ` [${s.cites.join(", ")}]` : "";
  const check =
    s.check && s.check.status !== "ok"
      ? ` (check: ${s.check.status}${s.check.reason ? `, ${s.check.reason}` : ""})`
      : "";
  return `${s.text}${cites}${check}`;
};

const renderBody = (raw: unknown): string => {
  const parsed = bodySchema.safeParse(raw);
  if (!parsed.success) {
    return JSON.stringify(raw, null, 1);
  }
  const body = parsed.data;
  const lines: string[] = [];
  if (body.title) {
    lines.push(`# ${body.title}`);
  }
  if (body.description) {
    lines.push(`Description: ${body.description}`);
  }
  if (body.standfirst.length > 0) {
    lines.push(body.standfirst.map(sentenceLine).join(" "));
  }
  for (const block of body.blocks) {
    lines.push(
      `## ${block.title ?? block.kind}`,
      ...block.sentences.map((s) => `- ${sentenceLine(s)}`)
    );
  }
  if (body.profile.length > 0) {
    lines.push(
      "## Profile",
      ...body.profile.map((s) => `- ${sentenceLine(s)}`)
    );
  }
  return lines.join("\n");
};

const renderWritten = (
  kind: "story" | "entity",
  written: z.infer<typeof writtenSchema>[]
) =>
  written.length === 0
    ? `No ${kind} was written.`
    : written
        .map((w) =>
          w.edition
            ? `<${kind} id="${w.id}" name="${w.name ?? ""}" revision="${w.edition.revision ?? ""}">\n${renderBody(w.edition.body)}\n</${kind}>`
            : `<${kind} id="${w.id}" name="${w.name ?? ""}">No edition written.</${kind}>`
        )
        .join("\n\n");

/** A column's outputs as the tuned agent's work shows in them. */
export const renderOutputs = (raw: unknown, agent: TunedAgent): string => {
  const parsed = outputsSchema.safeParse(raw);
  if (!parsed.success) {
    return "The column left no outputs.";
  }
  const outputs = parsed.data;
  if (agent === "reader") {
    return cut(
      `What the reader filed:\n${JSON.stringify(outputs.filed ?? null, null, 1)}\n\nThe writer's receipt:\n${JSON.stringify(outputs.receipt ?? null)}`,
      MAX_OUTPUTS
    );
  }
  return cut(
    agent === "storyEditor"
      ? renderWritten("story", outputs.stories)
      : renderWritten("entity", outputs.entities),
    MAX_OUTPUTS
  );
};

const transcriptSchema = z.object({
  status: z.string().optional(),
  outcome: z.string().optional(),
  messages: z.array(z.custom<Message>()).default([]),
});

const renderMessage = (m: Message, n: number): string => {
  if (m.role === "assistant") {
    const calls = (m.tool_calls ?? [])
      .map((c) => `→ ${c.function.name}(${c.function.arguments})`)
      .join("\n");
    return `[${n} assistant]\n${cut([m.content, calls].filter(Boolean).join("\n"), MAX_MESSAGE)}`;
  }
  if (m.role === "tool") {
    return `[${n} tool result]\n${cut(m.content, MAX_MESSAGE)}`;
  }
  return `[${n} ${m.role}]\n${cut(m.content, MAX_MESSAGE)}`;
};

/** Messages from..to of a stored transcript, each cut to a readable length. */
export const renderTranscript = (
  raw: unknown,
  from: number,
  to: number
): string => {
  const parsed = transcriptSchema.safeParse(raw);
  if (!parsed.success) {
    return "No transcript.";
  }
  const { messages, status, outcome } = parsed.data;
  const last = Math.min(to, messages.length - 1);
  if (from > last) {
    return `The transcript has ${messages.length} messages (0 to ${messages.length - 1}).`;
  }
  const shown = messages
    .slice(from, last + 1)
    .map((m, i) => renderMessage(m, from + i))
    .join("\n\n");
  return cut(
    `${messages.length} messages; the session ended ${status ?? "?"}: ${outcome ?? ""}\n\n${shown}`,
    MAX_TRANSCRIPT
  );
};

/** The opening an editor read: what it was given to work from. */
export const openingOf = (raw: unknown): string | null => {
  const parsed = transcriptSchema.safeParse(raw);
  const opening = parsed.success
    ? parsed.data.messages.find((m) => m.role === "user")
    : undefined;
  return opening ? cut(opening.content, MAX_OUTPUTS) : null;
};
