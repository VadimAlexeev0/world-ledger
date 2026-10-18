import { sql } from "drizzle-orm";
import {
  index,
  integer,
  primaryKey,
  sqliteTable,
  text,
} from "drizzle-orm/sqlite-core";

import { user } from "./auth";
import { document } from "./ingest";

const now = sql`(cast(unixepoch('subsecond') * 1000 as integer))`;

export const bundleKinds = [
  "multi_outlet",
  "adversarial",
  "state_media",
  "non_english",
  "follow_up",
  "symmetry",
] as const;

export const goldBundle = sqliteTable("gold_bundle", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  kind: text("kind", { enum: bundleKinds }).notNull(),
  rationale: text("rationale").notNull(),
  // For symmetry bundles: the bundle mirroring this one.
  mirrorOf: text("mirror_of"),
  createdAt: integer("created_at", { mode: "timestamp_ms" })
    .default(now)
    .notNull(),
});

export const goldDocument = sqliteTable(
  "gold_document",
  {
    bundleId: text("bundle_id")
      .notNull()
      .references(() => goldBundle.id, { onDelete: "cascade" }),
    documentId: text("document_id")
      .notNull()
      .references(() => document.id),
    // Documents sharing a group key within a bundle report the same event.
    eventGroup: text("event_group").notNull(),
    position: integer("position").notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.bundleId, table.documentId] }),
    index("gold_document_document_idx").on(table.documentId),
  ]
);

export const labelStatuses = ["draft", "corrected", "approved"] as const;

export const goldLabel = sqliteTable("gold_label", {
  documentId: text("document_id")
    .primaryKey()
    .references(() => document.id),
  draft: text("draft", { mode: "json" }).notNull(),
  corrected: text("corrected", { mode: "json" }),
  status: text("status", { enum: labelStatuses }).notNull().default("draft"),
  updatedBy: text("updated_by").references(() => user.id, {
    onDelete: "set null",
  }),
  createdAt: integer("created_at", { mode: "timestamp_ms" })
    .default(now)
    .notNull(),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" })
    .default(now)
    .$onUpdate(() => new Date())
    .notNull(),
});

export const evalStages = [
  "draft_labels",
  "extraction",
  "resolution",
  "matching",
  "integration",
  "assessment",
  "symmetry",
] as const;

export type EvalStage = (typeof evalStages)[number];

export const evalRun = sqliteTable("eval_run", {
  id: text("id").primaryKey(),
  stage: text("stage", { enum: evalStages }).notNull(),
  status: text("status", { enum: ["running", "done", "failed"] })
    .notNull()
    .default("running"),
  config: text("config", { mode: "json" }).notNull(),
  metrics: text("metrics", { mode: "json" }),
  error: text("error"),
  createdAt: integer("created_at", { mode: "timestamp_ms" })
    .default(now)
    .notNull(),
  finishedAt: integer("finished_at", { mode: "timestamp_ms" }),
});

export const evalResult = sqliteTable(
  "eval_result",
  {
    runId: text("run_id")
      .notNull()
      .references(() => evalRun.id, { onDelete: "cascade" }),
    documentId: text("document_id")
      .notNull()
      .references(() => document.id),
    metrics: text("metrics", { mode: "json" }).notNull(),
    output: text("output", { mode: "json" }),
  },
  (table) => [primaryKey({ columns: [table.runId, table.documentId] })]
);
