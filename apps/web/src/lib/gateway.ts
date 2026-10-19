import { isRecord } from "@/lib/format";

/** A logged request read back as its parts: what the model was told and with which settings. */
export interface ReadRequest {
  system: string;
  prompt: string;
  settings: [string, string][];
}

/** A logged response read back as the text the model wrote and the thinking it showed. */
export interface ReadResponse {
  text: string;
  thinking: string;
}

const DATA_LINE = /^data: ?/u;
const SETTINGS = ["model", "max_tokens", "temperature"] as const;

const textOf = (content: unknown): string => {
  if (typeof content === "string") {
    return content;
  }
  if (Array.isArray(content)) {
    return content
      .map((block) =>
        isRecord(block) && typeof block.text === "string" ? block.text : ""
      )
      .join("\n");
  }
  return "";
};

const parse = (text: string): unknown => {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
};

const effortOf = (body: Record<string, unknown>): string | null => {
  const config = body.output_config;
  if (isRecord(config) && typeof config.effort === "string") {
    return config.effort;
  }
  const { reasoning } = body;
  if (isRecord(reasoning) && typeof reasoning.effort === "string") {
    return reasoning.effort;
  }
  return null;
};

/**
 * An Anthropic or OpenAI-style request body as system text, prompt and settings. Null when the
 * gateway kept only a head of it, which does not parse.
 */
export const readRequest = (head: string | null): ReadRequest | null => {
  const body = head ? parse(head) : null;
  if (!isRecord(body)) {
    return null;
  }
  const messages = Array.isArray(body.messages)
    ? body.messages.filter(isRecord)
    : [];
  const system = [
    textOf(body.system),
    ...messages
      .filter((m) => m.role === "system")
      .map((m) => textOf(m.content)),
  ]
    .filter(Boolean)
    .join("\n\n");
  const prompt = messages
    .filter((m) => m.role !== "system")
    .map((m) => textOf(m.content))
    .join("\n\n");
  const settings: [string, string][] = SETTINGS.flatMap((key) =>
    body[key] === undefined
      ? []
      : [[key, String(body[key])] as [string, string]]
  );
  const effort = effortOf(body);
  if (effort) {
    settings.push(["effort", effort]);
  }
  return { system, prompt, settings };
};

const addEvent = (event: unknown, read: ReadResponse) => {
  if (!isRecord(event)) {
    return;
  }
  // Anthropic: content_block_delta events.
  const { delta } = event;
  if (isRecord(delta)) {
    if (typeof delta.text === "string") {
      read.text += delta.text;
    }
    if (typeof delta.thinking === "string") {
      read.thinking += delta.thinking;
    }
  }
  // OpenAI-style: choices[].delta.
  const choices = Array.isArray(event.choices) ? event.choices : [];
  for (const choice of choices) {
    const part = isRecord(choice) ? choice.delta : null;
    if (isRecord(part)) {
      if (typeof part.content === "string") {
        read.text += part.content;
      }
      if (typeof part.reasoning === "string") {
        read.thinking += part.reasoning;
      }
    }
  }
};

const readMessage = (body: Record<string, unknown>): ReadResponse => {
  const content = Array.isArray(body.content) ? body.content : [];
  const thinking = content
    .map((block) =>
      isRecord(block) && typeof block.thinking === "string"
        ? block.thinking
        : ""
    )
    .join("");
  const choices = Array.isArray(body.choices) ? body.choices : [];
  const message = isRecord(choices[0]) ? choices[0].message : null;
  const choiceText =
    isRecord(message) && typeof message.content === "string"
      ? message.content
      : "";
  return { text: textOf(content) || choiceText, thinking };
};

/**
 * A logged response as text: a streamed one is put back together from its events, which also
 * works on a head that stops mid-stream. Null when nothing readable is in it.
 */
export const readResponse = (head: string | null): ReadResponse | null => {
  if (!head) {
    return null;
  }
  const whole = parse(head);
  if (isRecord(whole)) {
    return readMessage(whole);
  }
  const read: ReadResponse = { text: "", thinking: "" };
  for (const line of head.split("\n")) {
    if (DATA_LINE.test(line)) {
      addEvent(parse(line.replace(DATA_LINE, "")), read);
    }
  }
  return read.text || read.thinking ? read : null;
};

/** JSON laid out for reading, or the text as it is. */
export const pretty = (text: string): string => {
  const value = parse(text);
  return value === null ? text : JSON.stringify(value, null, 2);
};
