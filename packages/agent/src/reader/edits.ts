import {
  fileClaimSchema,
  fileEntitySchema,
  fileOccurrenceSchema,
  occurrenceSchema,
  readClaimSchema,
  readEntitySchema,
} from "@world-ledger/ledger/contracts/reader";
import type {
  FileSubmission,
  ReadSubmission,
} from "@world-ledger/ledger/contracts/reader";
import { z } from "zod";

// The self-check as a coding agent works on a file: small edits to the record, each call applied
// as a whole and re-checked by code, which answers with the items as they now stand and what its
// checks still notice. Edits are cheaper to write than whole items, and every one is verified.

const MAX_EDITS = 40;

export const editSchema = z.object({
  edits: z
    .array(
      z.object({
        op: z
          .enum(["set", "add", "remove", "file"])
          .describe(
            "set a field of an item; add a whole new item; remove an item; file: replace a filing decision"
          ),
        key: z
          .string()
          .optional()
          .describe("The item's key (c4, o2, e3): for set and remove"),
        path: z
          .string()
          .optional()
          .describe(
            "For set: the field, such as modality, proposition, quantity, when, assertions[0].actor_label, assertions[1].via"
          ),
        value: z
          .unknown()
          .optional()
          .describe(
            "For set: the new value. For add: the whole item. For file: the whole decision."
          ),
        kind: z
          .enum(["claim", "occurrence", "entity"])
          .optional()
          .describe("For add and file: what kind of item or decision"),
      })
    )
    .min(1)
    .max(MAX_EDITS),
});
export type EditInput = z.infer<typeof editSchema>;
type Edit = EditInput["edits"][number];

type Lists = "entities" | "occurrences" | "claims";
const LISTS: Record<string, Lists> = {
  e: "entities",
  o: "occurrences",
  c: "claims",
};
const KIND_LIST: Record<NonNullable<Edit["kind"]>, Lists> = {
  entity: "entities",
  occurrence: "occurrences",
  claim: "claims",
};
const ITEM_SCHEMA = {
  entities: readEntitySchema,
  occurrences: occurrenceSchema,
  claims: readClaimSchema,
} as const;
const DECISION_SCHEMA = {
  entities: fileEntitySchema,
  occurrences: fileOccurrenceSchema,
  claims: fileClaimSchema,
} as const;

const SEGMENT = /(?<name>[^.[\]]+)|\[(?<index>\d+)\]/gu;

const pathOf = (path: string): (string | number)[] =>
  [...path.matchAll(SEGMENT)].map((m) =>
    m.groups?.index === undefined
      ? (m.groups?.name ?? "")
      : Number(m.groups.index)
  );

/** A copy of `item` with the value at `path` replaced. */
const setAt = (
  item: unknown,
  path: (string | number)[],
  value: unknown
): unknown => {
  const [head, ...rest] = path;
  if (head === undefined) {
    return value;
  }
  if (typeof head === "number") {
    const list = Array.isArray(item) ? [...item] : [];
    list[head] = setAt(list[head], rest, value);
    return list;
  }
  const record =
    item && typeof item === "object"
      ? { ...(item as Record<string, unknown>) }
      : {};
  record[head] = setAt(record[head], rest, value);
  return record;
};

const listOf = (key: string): Lists | undefined => LISTS[key.charAt(0)];

export interface Working {
  read: ReadSubmission;
  file: FileSubmission;
}

type Applied =
  | { ok: true; working: Working; touched: string[] }
  | { ok: false; error: string };

const issues = (error: z.ZodError) =>
  error.issues
    .map((i) => `${i.path.join(".") || "item"}: ${i.message}`)
    .join("; ");

const applySet = (w: Working, e: Edit): Applied => {
  const list = e.key ? listOf(e.key) : undefined;
  if (!(e.key && e.path && list)) {
    return { ok: false, error: "set needs a key (c…, o… or e…) and a path" };
  }
  const items = w.read[list] as { key: string }[];
  const at = items.findIndex((i) => i.key === e.key);
  if (at === -1) {
    return { ok: false, error: `${e.key} is not in your record` };
  }
  const changed = ITEM_SCHEMA[list].safeParse(
    setAt(items[at], pathOf(e.path), e.value)
  );
  if (!changed.success) {
    return { ok: false, error: `${e.key}.${e.path}: ${issues(changed.error)}` };
  }
  const next = items.map((item, i) => (i === at ? changed.data : item));
  return {
    ok: true,
    working: { ...w, read: { ...w.read, [list]: next } },
    touched: [e.key],
  };
};

const applyAdd = (w: Working, e: Edit): Applied => {
  const list = e.kind ? KIND_LIST[e.kind] : undefined;
  if (!list) {
    return {
      ok: false,
      error:
        "add needs kind: claim, occurrence or entity, and the whole item as value",
    };
  }
  const item = ITEM_SCHEMA[list].safeParse(e.value);
  if (!item.success) {
    return { ok: false, error: `new ${e.kind}: ${issues(item.error)}` };
  }
  const items = w.read[list] as { key: string }[];
  if (items.some((i) => i.key === item.data.key)) {
    return {
      ok: false,
      error: `${item.data.key} already exists; use set to change it`,
    };
  }
  return {
    ok: true,
    working: { ...w, read: { ...w.read, [list]: [...items, item.data] } },
    touched: [item.data.key],
  };
};

const applyRemove = (w: Working, e: Edit): Applied => {
  const list = e.key ? listOf(e.key) : undefined;
  if (!(e.key && list)) {
    return { ok: false, error: "remove needs a key" };
  }
  const items = w.read[list] as { key: string }[];
  if (!items.some((i) => i.key === e.key)) {
    return { ok: false, error: `${e.key} is not in your record` };
  }
  return {
    ok: true,
    working: {
      ...w,
      read: { ...w.read, [list]: items.filter((i) => i.key !== e.key) },
    },
    touched: [],
  };
};

const applyFile = (w: Working, e: Edit): Applied => {
  const list = e.kind ? KIND_LIST[e.kind] : undefined;
  if (!list) {
    return {
      ok: false,
      error:
        "file needs kind: claim, occurrence or entity, and the decision as value",
    };
  }
  const decision = DECISION_SCHEMA[list].safeParse(e.value);
  if (!decision.success) {
    return {
      ok: false,
      error: `${e.kind} decision: ${issues(decision.error)}`,
    };
  }
  const decisions = w.file[list] as { key: string }[];
  const next = [
    ...decisions.filter((d) => d.key !== decision.data.key),
    decision.data,
  ];
  return {
    ok: true,
    working: { ...w, file: { ...w.file, [list]: next } },
    touched: [],
  };
};

const APPLY: Record<Edit["op"], (w: Working, e: Edit) => Applied> = {
  set: applySet,
  add: applyAdd,
  remove: applyRemove,
  file: applyFile,
};

/** All edits of one call, in order; any failure leaves the record as it was. */
export const applyEdits = (
  working: Working,
  edits: Edit[]
):
  | { ok: true; working: Working; touched: string[] }
  | { ok: false; errors: string[] } => {
  let current = working;
  const touched: string[] = [];
  const errors: string[] = [];
  for (const [i, edit] of edits.entries()) {
    const applied = APPLY[edit.op](current, edit);
    if (applied.ok) {
      current = applied.working;
      touched.push(...applied.touched);
    } else {
      errors.push(
        `edit ${i + 1} (${edit.op}${edit.key ? ` ${edit.key}` : ""}): ${applied.error}`
      );
    }
  }
  return errors.length > 0
    ? { ok: false, errors }
    : { ok: true, working: current, touched };
};
