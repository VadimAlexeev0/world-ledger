import type { Ref, RefType, Segment } from "./views";

// Inline references in editor prose: [label](id), where the id's prefix names the record type.
const REFERENCE = /\[(?<label>[^\]]+)\]\((?<id>[a-z]+_[A-Za-z0-9_]+)\)/gu;

const PREFIXES: Record<string, RefType> = {
  ent: "entity",
  ev: "event",
  st: "story",
  cl: "claim",
};

export const refOf = (id: string): Ref | null => {
  const type = PREFIXES[id.split("_")[0] ?? ""];
  return type ? { type, id } : null;
};

/** Text split into plain runs and references; an id of no known type stays plain text. */
export const parseSegments = (text: string): Segment[] => {
  const segments: Segment[] = [];
  let last = 0;
  for (const match of text.matchAll(REFERENCE)) {
    const { label = "", id = "" } = match.groups ?? {};
    const index = match.index ?? 0;
    if (index > last) {
      segments.push({ kind: "text", text: text.slice(last, index) });
    }
    const ref = refOf(id);
    segments.push(
      ref ? { kind: "ref", text: label, ref } : { kind: "text", text: label }
    );
    last = index + match[0].length;
  }
  if (last < text.length) {
    segments.push({ kind: "text", text: text.slice(last) });
  }
  return segments;
};

/** Every id a text references, for validation. */
export const referencedIds = (text: string): string[] =>
  [...text.matchAll(REFERENCE)].map((m) => m.groups?.id ?? "");

export const plainText = (text: string): string =>
  text.replaceAll(REFERENCE, "$<label>");
