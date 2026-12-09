import { caseScopes, faultKinds } from "@world-ledger/domain/vocabulary";
import { sql } from "drizzle-orm";
import {
  index,
  integer,
  primaryKey,
  real,
  sqliteTable,
  text,
} from "drizzle-orm/sqlite-core";

// The owner's cases (learning.md §3, §10): every owner action with its why, and what was
// around it, captured without asking: the record before and after, the agent session that produced
// it, that session's model and prompt revision, and the source, story and entities involved.
// Outside the ledger: written by the API beside the action, never by the Ledger writer.

export const caseActions = [
  // A development session's note on an agent's work, for a trial of the learning loop.
  "note",
  // The owner asking the teacher to run.
  "teach",
  // On data.
  "hide",
  "delete",
  "undo",
  "rename",
  "approve",
  "reject",
  "flag_confirm",
  "flag_dismiss",
  "merge",
  "move",
  "relink",
  "retype",
  "describe",
  "rewrite",
  "fix_attribution",
  "rejudge",
  "redo",
  // Operational.
  "pause_source",
  "resume_source",
  "read_now",
  "edit_again",
  "audit",
  "processing_on",
  "processing_off",
  // A job moved to another model, or back to its default (owner, 8 Dec 2026).
  "choose_model",
  // The ledger saved, emptied after saving, or replaced by a saved one (design.md §13.7).
  "ledger_save",
  "ledger_fresh",
  "ledger_restore",
  // On the prompts.
  "prompt_live",
  "prompt_reject",
  "prompt_rollback",
  "prompt_draft",
] as const;
export type CaseAction = (typeof caseActions)[number];

export const caseStatuses = [
  // Written as the action starts; the action has not answered yet.
  "pending",
  // The action went through.
  "done",
  // Written by a development session to try the learning loop: no action stands behind it, no
  // production session sees it as a precedent, and only a trial teacher run reads it.
  "trial",
] as const;
export type CaseStatus = (typeof caseStatuses)[number];

const at = (name: string) => integer(name, { mode: "timestamp_ms" });

export const ownerCase = sqliteTable(
  "owner_case",
  {
    id: text("id").primaryKey(),
    action: text("action", { enum: caseActions }).notNull(),
    status: text("status", { enum: caseStatuses }).notNull(),
    // What it was done to: a ledger subject, a source, a document, a proposal, a flag or a
    // prompt revision.
    subjectKind: text("subject_kind").notNull(),
    subjectId: text("subject_id").notNull(),
    // One line naming it, as the owner saw it: "Claim: Talks resumed in Doha".
    subjectLabel: text("subject_label"),
    // The why.
    reason: text("reason").notNull(),
    fault: text("fault", { enum: faultKinds }).notNull(),
    scope: text("scope", { enum: caseScopes }).notNull(),
    // The owner's user ID, or "session" for a development session.
    author: text("author").notNull(),
    // Captured: the agent whose work it is about, its session, model and prompt revision.
    agent: text("agent"),
    sessionId: text("session_id"),
    model: text("model"),
    promptRevision: text("prompt_revision"),
    sourceId: text("source_id"),
    storyId: text("story_id"),
    entityIds: text("entity_ids", { mode: "json" })
      .$type<string[]>()
      .notNull()
      .default(sql`'[]'`),
    // For a "kind" scope: the story's or the entity's kind, such as "person".
    kindKey: text("kind_key"),
    before: text("before", { mode: "json" }).$type<unknown>(),
    after: text("after", { mode: "json" }).$type<unknown>(),
    // What the action returned: a correction's receipt, the sessions it started.
    outcome: text("outcome", { mode: "json" }).$type<unknown>(),
    // The prompt revision a lesson folded it into, once one did.
    lessonRevision: text("lesson_revision"),
    // The teacher run that read it, so the next reads only what is new.
    seenBy: text("seen_by"),
    createdAt: at("created_at")
      .default(sql`(cast(unixepoch('subsecond') * 1000 as integer))`)
      .notNull(),
    doneAt: at("done_at"),
  },
  (t) => [
    index("owner_case_created_idx").on(t.createdAt),
    // Precedents by scope and kind, newest first.
    index("owner_case_scope_idx").on(t.agent, t.scope, t.kindKey, t.createdAt),
    index("owner_case_story_idx").on(t.storyId, t.createdAt),
    index("owner_case_seen_idx").on(t.seenBy, t.agent),
    index("owner_case_agent_idx").on(t.agent, t.createdAt),
    index("owner_case_subject_idx").on(t.subjectKind, t.subjectId),
    index("owner_case_source_idx").on(t.sourceId, t.createdAt),
  ]
);

/** A case shown to an agent's session as a precedent (learning.md §5). */
export const caseUse = sqliteTable(
  "case_use",
  {
    caseId: text("case_id").notNull(),
    sessionId: text("session_id").notNull(),
    agent: text("agent").notNull(),
    // The story, entity or document the session was about.
    subjectId: text("subject_id").notNull(),
    createdAt: at("created_at")
      .default(sql`(cast(unixepoch('subsecond') * 1000 as integer))`)
      .notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.caseId, t.sessionId] }),
    index("case_use_session_idx").on(t.sessionId),
  ]
);

export const teacherRunStatuses = [
  "running",
  // Proposed its lessons; their replays run.
  "replaying",
  "done",
  "failed",
] as const;

/** A note for a development session: a check, a threshold, a scope rule the teacher would add in code. */
export interface CodeProposal {
  agent: string;
  title: string;
  detail: string;
  cases: string[];
}

/** The teacher (learning.md §6.2): one run reads the new cases and proposes lessons. */
export const teacherRun = sqliteTable(
  "teacher_run",
  {
    id: text("id").primaryKey(),
    status: text("status", { enum: teacherRunStatuses }).notNull(),
    // The owner's user ID, or "self" when the learning loop started it (§8).
    startedBy: text("started_by").notNull(),
    // Why it ran: the owner's words, or what tripped it.
    reason: text("reason"),
    // A trial run reads only trial cases (a development session's), never the owner's.
    trial: integer("trial", { mode: "boolean" }).notNull().default(false),
    cases: text("cases", { mode: "json" })
      .$type<string[]>()
      .notNull()
      .default(sql`'[]'`),
    // The proposed revisions, and the replays that test them.
    lessons: text("lessons", { mode: "json" })
      .$type<string[]>()
      .notNull()
      .default(sql`'[]'`),
    replays: text("replays", { mode: "json" })
      .$type<string[]>()
      .notNull()
      .default(sql`'[]'`),
    codeProposals: text("code_proposals", { mode: "json" })
      .$type<CodeProposal[]>()
      .notNull()
      .default(sql`'[]'`),
    summary: text("summary"),
    costUsd: real("cost_usd").notNull().default(0),
    error: text("error"),
    startedAt: at("started_at")
      .default(sql`(cast(unixepoch('subsecond') * 1000 as integer))`)
      .notNull(),
    endedAt: at("ended_at"),
  },
  (t) => [index("teacher_run_started_idx").on(t.startedAt)]
);
