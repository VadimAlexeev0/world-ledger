import type { Ref, Segment } from "./views/base";

// Inline references in editor prose: [label](id), where the id's prefix names the record type.
const REFERENCE = /\[(?<label>[^\]]+)\]\((?<id>[a-z]+_[A-Za-z0-9_]+)\)/gu;

const PREFIXES = {
  ent: "entity",
  ev: "event",
  st: "story",
  cl: "claim",
} as const;

export type ReferencedType = (typeof PREFIXES)[keyof typeof PREFIXES];

const isPrefix = (prefix: string): prefix is keyof typeof PREFIXES =>
  Object.hasOwn(PREFIXES, prefix);

/** The kind of record an ID names, by its prefix. */
export const refTypeOf = (id: string): ReferencedType | null => {
  const [prefix = ""] = id.split("_");
  return isPrefix(prefix) ? PREFIXES[prefix] : null;
};

/** Where a referenced ID leads, or null when the reader holds no such record. */
export type ResolveRef = (id: string) => Ref | null;

/** Text split into plain runs and references; a reference that resolves to nothing stays text. */
export const parseSegments = (text: string, resolve: ResolveRef): Segment[] => {
  const segments: Segment[] = [];
  let last = 0;
  for (const match of text.matchAll(REFERENCE)) {
    const { label = "", id = "" } = match.groups ?? {};
    const index = match.index ?? 0;
    if (index > last) {
      segments.push({ kind: "text", text: text.slice(last, index) });
    }
    const ref = resolve(id);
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

/** Every id a text references, for validation and for loading what a view links to. */
export const referencedIds = (text: string): string[] =>
  [...text.matchAll(REFERENCE)].map((m) => m.groups?.id ?? "");

export const plainText = (text: string): string =>
  text.replaceAll(REFERENCE, "$<label>");
