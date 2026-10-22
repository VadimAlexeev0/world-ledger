import { sql } from "drizzle-orm";
import {
  index,
  integer,
  sqliteTable,
  text,
  uniqueIndex,
} from "drizzle-orm/sqlite-core";

// Every agent's prompt under version control (LEARNING-PLAN.md §6.1): each revision is the whole
// prompt, with its parent, who made it and why, the cases it rests on and its test evidence. One
// revision per agent is live, and production reads it at each session's start. Outside the ledger:
// these are the pipeline's instructions, not the record.

export const revisionKinds = [
  // Imported from the code's prompt set, with what was live since re-applied on top.
  "shipped",
  // The teacher's, from the owner's cases.
  "lesson",
  // The owner's, in the prompt editor.
  "edit",
  // The playground's advisor's.
  "advisor",
  // An older revision's text made live again.
  "rollback",
] as const;
export type RevisionKind = (typeof revisionKinds)[number];

export const revisionStatuses = [
  "draft",
  "proposed",
  "live",
  // Live once, since replaced.
  "retired",
  "rejected",
] as const;
export type RevisionStatus = (typeof revisionStatuses)[number];

/** One find and replace on one prompt part, as the advisor and the teacher propose them. */
export interface PromptEdit {
  part: string;
  find: string;
  replace: string;
}

/** A part where a rebase could not keep both sides, and why. */
export interface RebaseConflict {
  part: string;
  reason: string;
}

const at = (name: string) => integer(name, { mode: "timestamp_ms" });

export const promptRevision = sqliteTable(
  "prompt_revision",
  {
    id: text("id").primaryKey(),
    // "reader", "storyEditor" or "entityEditor".
    agent: text("agent").notNull(),
    // Per agent, from 1: "Reader r4".
    n: integer("n").notNull(),
    parentId: text("parent_id"),
    kind: text("kind", { enum: revisionKinds }).notNull(),
    status: text("status", { enum: revisionStatuses }).notNull(),
    title: text("title").notNull(),
    // Why its author made it.
    why: text("why"),
    // Every part's text: the revision runs as it is.
    parts: text("parts", { mode: "json" })
      .$type<Record<string, string>>()
      .notNull(),
    // The parts that differ from its parent, and the exact edits where it came from them.
    changed: text("changed", { mode: "json" })
      .$type<string[]>()
      .notNull()
      .default(sql`'[]'`),
    edits: text("edits", { mode: "json" }).$type<PromptEdit[]>(),
    // The code's prompt set it derives from, such as "reader-11", and for an import from the code
    // the code's own text, the base the next import merges from.
    shipped: text("shipped").notNull(),
    codeParts: text("code_parts", { mode: "json" }).$type<
      Record<string, string>
    >(),
    // "code", the owner's user ID, "session", an advisor run or a teacher run.
    author: text("author").notNull(),
    cases: text("cases", { mode: "json" })
      .$type<string[]>()
      .notNull()
      .default(sql`'[]'`),
    // The replay that tested it: its playground run and the verdicts.
    evidence: text("evidence", { mode: "json" }).$type<unknown>(),
    conflicts: text("conflicts", { mode: "json" }).$type<RebaseConflict[]>(),
    // Who made it live or rejected it, and why.
    decidedBy: text("decided_by"),
    decidedWhy: text("decided_why"),
    decidedAt: at("decided_at"),
    liveAt: at("live_at"),
    retiredAt: at("retired_at"),
    createdAt: at("created_at")
      .default(sql`(cast(unixepoch('subsecond') * 1000 as integer))`)
      .notNull(),
  },
  (t) => [
    uniqueIndex("prompt_revision_agent_n_idx").on(t.agent, t.n),
    index("prompt_revision_agent_status_idx").on(t.agent, t.status),
  ]
);

/** Each agent's live revision: one row per agent, moved by making a revision live. */
export const promptLive = sqliteTable("prompt_live", {
  agent: text("agent").primaryKey(),
  revisionId: text("revision_id").notNull(),
  since: at("since").notNull(),
});
