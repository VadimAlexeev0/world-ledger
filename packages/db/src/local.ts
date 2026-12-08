import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";

import { Miniflare } from "miniflare";

import { createDb } from "./index";
import { migrate, statementsOf } from "./migrate";
import type { Migration } from "./migrate";

// A local D1 with the real migrations applied, for tests and trials (architecture.md §9). Node only:
// never imported by a Worker.

const MIGRATIONS = path.join(import.meta.dirname, "migrations");

/**
 * Where the local reader stack keeps its database: the seed writes it, the local server and the QA
 * tool read it. Under the repository's `.local/`, which git ignores. `LOCAL_D1_DIR` points the
 * whole stack at another, such as a copy of a ledger the real reader filled.
 */
export const LOCAL_D1_DIR =
  process.env.LOCAL_D1_DIR ??
  path.join(import.meta.dirname, "..", "..", "..", ".local", "d1");

/** Every migration, read from its folder, oldest first. */
export const migrationsOnDisk = (): Migration[] =>
  readdirSync(MIGRATIONS, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
    .toSorted()
    .map((name) => ({
      name,
      statements: statementsOf(
        readFileSync(path.join(MIGRATIONS, name, "migration.sql"), "utf-8")
      ),
    }));

export interface LocalD1 {
  d1: D1Database;
  db: ReturnType<typeof createDb>;
  dispose: () => Promise<void>;
}

/** A fresh database, or the one kept at `persist`, migrated to the newest schema. */
export const localD1 = async (persist?: string): Promise<LocalD1> => {
  const mf = new Miniflare({
    modules: true,
    script: "export default {}",
    d1Databases: { DB: "local" },
    ...(persist ? { d1Persist: persist } : {}),
  });
  const d1 = (await mf.getD1Database("DB")) as unknown as D1Database;
  await migrate(d1, migrationsOnDisk());
  return { d1, db: createDb({ DB: d1 }), dispose: () => mf.dispose() };
};
