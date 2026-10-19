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
