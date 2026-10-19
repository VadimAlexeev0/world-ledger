import { sql } from "drizzle-orm";
import { index, integer, sqliteTable, text } from "drizzle-orm/sqlite-core";

const now = sql`(cast(unixepoch('subsecond') * 1000 as integer))`;

export const sourceKinds = [
  "outlet",
  "wire",
  "state_media",
  "public_broadcaster",
  "official",
  "aggregator",
] as const;

export const fetchModes = ["direct", "browser"] as const;

export const source = sqliteTable("source", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  homepage: text("homepage").notNull(),
  kind: text("kind", { enum: sourceKinds }).notNull(),
  // Ownership or state affiliation, e.g. "ru-state", "uk-public". Independent origins differ.
  originGroup: text("origin_group").notNull(),
  bloc: text("bloc").notNull(),
  country: text("country").notNull(),
  language: text("language").notNull(),
  feeds: text("feeds", { mode: "json" }).$type<string[]>().notNull(),
  fetchMode: text("fetch_mode", { enum: fetchModes })
    .notNull()
    .default("direct"),
  active: integer("active", { mode: "boolean" }).notNull().default(true),
  // The admin's switch: a paused source is not read until it is resumed. The registry sync leaves it alone.
  paused: integer("paused", { mode: "boolean" }).notNull().default(false),
  createdAt: integer("created_at", { mode: "timestamp_ms" })
    .default(now)
    .notNull(),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" })
    .default(now)
    .$onUpdate(() => new Date())
    .notNull(),
});

export const documentStatuses = [
  "discovered",
  "fetched",
  // Claimed by a backlog run: triage and extraction go through the Message Batches API.
  "queued",
  "scrape_failed",
  "processing",
  "processed",
  "skipped",
  "failed",
] as const;

export type DocumentStatus = (typeof documentStatuses)[number];

export interface DocumentTriage {
  newsworthy: boolean;
  reason: string;
  family: string;
  impact: "low" | "medium" | "high" | "critical";
}

export const document = sqliteTable(
  "document",
  {
    id: text("id").primaryKey(),
    sourceId: text("source_id")
      .notNull()
      .references(() => source.id),
    url: text("url").notNull(),
    // sha256 of the canonical URL: mechanical idempotency only, never semantic identity.
    fingerprint: text("fingerprint").notNull().unique(),
    title: text("title"),
    byline: text("byline"),
    language: text("language"),
    publishedAt: integer("published_at", { mode: "timestamp_ms" }),
    status: text("status", { enum: documentStatuses })
      .notNull()
      .default("discovered"),
    failureReason: text("failure_reason"),
    fetchAttempts: integer("fetch_attempts").notNull().default(0),
    // R2 key of the extracted body text; null until fetched.
    bodyKey: text("body_key"),
    bodyChars: integer("body_chars"),
    bodyHash: text("body_hash"),
    discoveredAt: integer("discovered_at", { mode: "timestamp_ms" })
      .default(now)
      .notNull(),
    fetchedAt: integer("fetched_at", { mode: "timestamp_ms" }),
    // Triage output: newsworthiness, family and impact hint.
    triage: text("triage", { mode: "json" }).$type<DocumentTriage>(),
    processedAt: integer("processed_at", { mode: "timestamp_ms" }),
    updatedAt: integer("updated_at", { mode: "timestamp_ms" })
      .default(now)
      .$onUpdate(() => new Date())
      .notNull(),
  },
  (table) => [
    index("document_source_idx").on(table.sourceId, table.discoveredAt),
    index("document_status_idx").on(table.status, table.discoveredAt),
    // Replication into ledger versions walks changes in this order (apps/pipeline/src/ingest/replicate.ts).
    index("document_updated_idx").on(table.updatedAt, table.id),
  ]
);

export const ingestRun = sqliteTable(
  "ingest_run",
  {
    id: text("id").primaryKey(),
    sourceId: text("source_id")
      .notNull()
      .references(() => source.id),
    startedAt: integer("started_at", { mode: "timestamp_ms" }).notNull(),
    finishedAt: integer("finished_at", { mode: "timestamp_ms" }).notNull(),
    feedItems: integer("feed_items").notNull(),
    discovered: integer("discovered").notNull(),
    error: text("error"),
  },
  (table) => [
    index("ingest_run_source_idx").on(table.sourceId, table.startedAt),
  ]
);

// MinHash sketches of recent bodies, to skip a same-source republication before any model call.
// Kept only for the comparison window and pruned after it.
export const documentSketch = sqliteTable(
  "document_sketch",
  {
    documentId: text("document_id")
      .primaryKey()
      .references(() => document.id, { onDelete: "cascade" }),
    sourceId: text("source_id").notNull(),
    // Base64 of the MinHash signature (32-bit minima).
    signature: text("signature").notNull(),
    createdAt: integer("created_at", { mode: "timestamp_ms" })
      .default(now)
      .notNull(),
  },
  (table) => [
    index("document_sketch_source_idx").on(table.sourceId, table.createdAt),
  ]
);
