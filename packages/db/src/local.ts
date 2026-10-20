import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";

import { Miniflare } from "miniflare";

import { createDb } from "./index";

// A local D1 with the real migrations applied, for tests and trials (ARCHITECTURE.md §9). Node only:
// never imported by a Worker.

const MIGRATIONS = path.join(import.meta.dirname, "migrations");
const BREAKPOINT = "--> statement-breakpoint";

/**
 * Where the local reader stack keeps its database: the seed writes it, the local server and the QA
 * tool read it. Under the repository's `.local/`, which git ignores.
 */
export const LOCAL_D1_DIR = path.join(
  import.meta.dirname,
  "..",
  "..",
  "..",
  ".local",
  "d1"
);

const migrationStatements = (): string[] =>
  readdirSync(MIGRATIONS)
    .toSorted()
    .flatMap((dir) =>
      readFileSync(path.join(MIGRATIONS, dir, "migration.sql"), "utf-8")
        .split(BREAKPOINT)
        .map((statement) => statement.trim())
        .filter(Boolean)
    );

export interface LocalD1 {
  d1: D1Database;
  db: ReturnType<typeof createDb>;
  dispose: () => Promise<void>;
}

/** A fresh database, or the one kept at `persist` (migrated on first use). */
export const localD1 = async (persist?: string): Promise<LocalD1> => {
  const mf = new Miniflare({
    modules: true,
    script: "export default {}",
    d1Databases: { DB: "local" },
    ...(persist ? { d1Persist: persist } : {}),
  });
  const d1 = (await mf.getD1Database("DB")) as unknown as D1Database;
  const migrated = await d1
    .prepare("select 1 from sqlite_master where name = 'search'")
    .first();
  if (!migrated) {
    await d1.batch(migrationStatements().map((s) => d1.prepare(s)));
  }
  return { d1, db: createDb({ DB: d1 }), dispose: () => mf.dispose() };
};
