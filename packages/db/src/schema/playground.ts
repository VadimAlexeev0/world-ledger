import { sql } from "drizzle-orm";
import {
  index,
  integer,
  real,
  sqliteTable,
  text,
} from "drizzle-orm/sqlite-core";

// The playground (PLAYGROUND-PLAN.md §4.1): comparisons of models and prompts, each column run on
// its own scratch ledger. Only the index lives here: what was run, how it went, and where its
// transcripts and outputs are in R2. Nothing here is part of the ledger, and none of its spend
// counts against the pipeline's daily budget.

const createdAt = () =>
  integer("created_at", { mode: "timestamp_ms" })
    .default(sql`(cast(unixepoch('subsecond') * 1000 as integer))`)
    .notNull();

export const playgroundStatuses = [
  "waiting",
  "running",
  "done",
  "failed",
] as const;

export const playgroundSubjects = ["document", "story", "entity"] as const;

/** One comparison: a subject, a snapshot of the ledger, and the columns run on it. */
export const playgroundRun = sqliteTable(
  "playground_run",
  {
    id: text("id").primaryKey(),
    // What the columns start from: a captured document for the whole chain, or a story or entity
    // for its editor alone.
    subjectKind: text("subject_kind", { enum: playgroundSubjects }).notNull(),
    subjectId: text("subject_id").notNull(),
    snapshotId: text("snapshot_id"),
    // Who started it: the owner, the advisor, or a development session.
    startedBy: text("started_by").notNull(),
    note: text("note"),
    status: text("status", { enum: playgroundStatuses })
      .notNull()
      .default("waiting"),
    costUsd: real("cost_usd").notNull().default(0),
    createdAt: createdAt(),
    endedAt: integer("ended_at", { mode: "timestamp_ms" }),
  },
  (t) => [index("playground_run_created_idx").on(t.createdAt)]
);

/** One configuration within a run: models and prompts by agent, and which agents run. */
export const playgroundColumn = sqliteTable(
  "playground_column",
  {
    id: text("id").primaryKey(),
    runId: text("run_id")
      .notNull()
      .references(() => playgroundRun.id, { onDelete: "cascade" }),
    position: integer("position").notNull(),
    label: text("label").notNull(),
    // The column's configuration as the store's schema validates it (store/playground/config.ts).
    config: text("config", { mode: "json" }).$type<unknown>().notNull(),
    status: text("status", { enum: playgroundStatuses })
      .notNull()
      .default("waiting"),
    outcome: text("outcome"),
    turns: integer("turns").notNull().default(0),
    costUsd: real("cost_usd").notNull().default(0),
    // What the scratch ledger was seeded with, and where the column's outputs are in R2.
    seed: text("seed", { mode: "json" }).$type<unknown>(),
    outputsKey: text("outputs_key"),
    startedAt: integer("started_at", { mode: "timestamp_ms" }),
    endedAt: integer("ended_at", { mode: "timestamp_ms" }),
  },
  (t) => [index("playground_column_run_idx").on(t.runId)]
);

/** One agent session within a column, with its figures and its transcript in R2. */
export const playgroundSession = sqliteTable(
  "playground_session",
  {
    id: text("id").primaryKey(),
    columnId: text("column_id")
      .notNull()
      .references(() => playgroundColumn.id, { onDelete: "cascade" }),
    agent: text("agent").notNull(),
    subjectKind: text("subject_kind").notNull(),
    subjectId: text("subject_id").notNull(),
    // Its name in the column's own ledger, where a new entity or story may be the only copy.
    subjectName: text("subject_name"),
    model: text("model"),
    status: text("status", { enum: playgroundStatuses })
      .notNull()
      .default("running"),
    outcome: text("outcome"),
    turns: integer("turns").notNull().default(0),
    inputTokens: integer("input_tokens").notNull().default(0),
    outputTokens: integer("output_tokens").notNull().default(0),
    costUsd: real("cost_usd").notNull().default(0),
    startedAt: integer("started_at", { mode: "timestamp_ms" })
      .default(sql`(cast(unixepoch('subsecond') * 1000 as integer))`)
      .notNull(),
    endedAt: integer("ended_at", { mode: "timestamp_ms" }),
    transcriptKey: text("transcript_key"),
  },
  (t) => [index("playground_session_column_idx").on(t.columnId)]
);

/** A saved prompt version: the shipped set it starts from and the parts it replaces. Never live. */
export const promptVersion = sqliteTable(
  "prompt_version",
  {
    id: text("id").primaryKey(),
    agent: text("agent").notNull(),
    name: text("name").notNull(),
    // The shipped version it changes, such as "reader-11".
    parent: text("parent").notNull(),
    parts: text("parts", { mode: "json" })
      .$type<Record<string, string>>()
      .notNull(),
    // The owner, the advisor, or a development session.
    author: text("author").notNull(),
    reason: text("reason"),
    createdAt: createdAt(),
  },
  (t) => [index("prompt_version_agent_idx").on(t.agent, t.createdAt)]
);
