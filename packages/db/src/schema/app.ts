import { sql } from "drizzle-orm";
import { integer, sqliteTable, text } from "drizzle-orm/sqlite-core";

import { user } from "./auth";

// Switches the owner flips from the admin console, such as live processing. Kept through a
// ledger wipe, which clears only ledger, ingest and eval tables.
export const setting = sqliteTable("setting", {
  key: text("key").primaryKey(),
  value: text("value").notNull(),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" })
    .default(sql`(cast(unixepoch('subsecond') * 1000 as integer))`)
    .$onUpdate(() => new Date())
    .notNull(),
});

export const invite = sqliteTable("invite", {
  email: text("email").primaryKey(),
  role: text("role", { enum: ["reader", "admin"] })
    .notNull()
    .default("reader"),
  invitedBy: text("invited_by").references(() => user.id, {
    onDelete: "set null",
  }),
  createdAt: integer("created_at", { mode: "timestamp_ms" })
    .default(sql`(cast(unixepoch('subsecond') * 1000 as integer))`)
    .notNull(),
});

export const ledgerSlots = ["a", "b", "c"] as const;
export type LedgerSlot = (typeof ledgerSlots)[number];
export const ledgerPipelines = ["classic", "agentic"] as const;
export type LedgerPipeline = (typeof ledgerPipelines)[number];

export const modelProviders = ["anthropic", "openrouter"] as const;
export type ModelProvider = (typeof modelProviders)[number];
// Reasoning efforts the pipeline sends, lowest first.
export const modelEfforts = ["low", "medium", "high", "xhigh", "max"] as const;
export type ModelEffort = (typeof modelEfforts)[number];

/** USD per million tokens. */
export interface ModelPrice {
  input: number;
  output: number;
  cacheRead: number;
  cacheWrite: number;
}

/**
 * A model picked from a provider's catalog. Its price is copied from the catalog when picked, so
 * spend is counted for a model the code has no price for.
 */
export interface ModelChoice {
  provider: ModelProvider;
  model: string;
  // Reasoning effort, where the model takes one; the stage's own when null.
  effort: ModelEffort | null;
  // The efforts the model takes, from its catalog entry: a stage's effort is fitted to them.
  efforts?: string[];
  // How it is held to a stage's JSON schema: by the provider, or by the prompt and validation.
  output?: "schema" | "json";
  // Whether it takes tools; a stage that offers some answers without them when it does not.
  tools?: boolean;
  price: ModelPrice | null;
}

/** The models a version runs: one for every stage, and any stage's own. Unset, the code's. */
export interface ModelProfile {
  all?: ModelChoice;
  stages?: Record<string, ModelChoice>;
}

// A version of the ledger: its own processing and records over the shared sources and documents,
// so pipelines and models can be compared on the same reporting. Slot a lives in this core
// database; b and c each have a database and vector indexes of their own.
export const ledgerVersion = sqliteTable("ledger_version", {
  slot: text("slot", { enum: ledgerSlots }).primaryKey(),
  name: text("name").notNull(),
  pipeline: text("pipeline", { enum: ledgerPipelines })
    .notNull()
    .default("classic"),
  // A wipe bumps it, so the version's workflows, Durable Objects and queued work start afresh.
  generation: integer("generation").notNull().default(0),
  // Documents discovered from this time on are copied in; an earlier time backfills.
  startsAt: integer("starts_at", { mode: "timestamp_ms" }).notNull(),
  // How far replication has copied core documents, ordered by (updated_at, id).
  copiedAt: integer("copied_at").notNull().default(0),
  copiedId: text("copied_id").notNull().default(""),
  models: text("models", { mode: "json" })
    .$type<ModelProfile>()
    .notNull()
    .default({}),
  createdAt: integer("created_at", { mode: "timestamp_ms" })
    .default(sql`(cast(unixepoch('subsecond') * 1000 as integer))`)
    .notNull(),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" })
    .default(sql`(cast(unixepoch('subsecond') * 1000 as integer))`)
    .$onUpdate(() => new Date())
    .notNull(),
});
