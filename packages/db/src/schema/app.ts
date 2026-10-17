import { sql } from "drizzle-orm";
import { integer, sqliteTable, text } from "drizzle-orm/sqlite-core";

import { user } from "./auth";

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
