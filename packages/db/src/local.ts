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
 * tool read it. Under the repository's `.local/`, which git ignores. `LOCAL_D1_DIR` points the
 * whole stack at another, such as a copy of a ledger the real reader filled.
 */
export const LOCAL_D1_DIR =
  process.env.LOCAL_D1_DIR ??
  path.join(import.meta.dirname, "..", "..", "..", ".local", "d1");

// Which migrations a kept database has had. Local only: production's D1 keeps its own record.
const APPLIED_TABLE = "local_migration";
// What a statement says when a database already has what it makes.
const ALREADY_THERE = /already exists|duplicate column name/u;

const migrations = (): { name: string; statements: string[] }[] =>
  readdirSync(MIGRATIONS)
    .toSorted()
    .map((name) => ({
      name,
      statements: readFileSync(
        path.join(MIGRATIONS, name, "migration.sql"),
        "utf-8"
      )
        .split(BREAKPOINT)
        .map((statement) => statement.trim())
        .filter(Boolean),
    }));

const exists = async (d1: D1Database, table: string): Promise<boolean> =>
  (await d1
    .prepare("select 1 from sqlite_master where name = ?")
    .bind(table)
    .first()) !== null;

/** Runs a migration on a database that may already have some of what it makes. */
const replay = async (d1: D1Database, statements: string[]): Promise<void> => {
  for (const statement of statements) {
    try {
      // oxlint-disable-next-line no-await-in-loop -- statements run in order
      await d1.prepare(statement).run();
    } catch (error) {
      if (!(error instanceof Error && ALREADY_THERE.test(error.message))) {
        throw error;
      }
    }
  }
};

/**
 * Brings a database up to the newest migration, so a ledger kept on disk survives a schema change.
 * A database kept before migrations were recorded replays each one statement by statement, skipping
 * what it already has; the migrations so far only create tables and add columns, so that is safe.
 */
const migrate = async (d1: D1Database): Promise<void> => {
  const unrecorded =
    !(await exists(d1, APPLIED_TABLE)) && (await exists(d1, "search"));
  await d1
    .prepare(
      `create table if not exists ${APPLIED_TABLE} (name text primary key)`
    )
    .run();
  const { results } = await d1
    .prepare(`select name from ${APPLIED_TABLE}`)
    .all<{ name: string }>();
  const applied = new Set(results.map((r) => r.name));
  const record = (name: string) =>
    d1.prepare(`insert into ${APPLIED_TABLE} (name) values (?)`).bind(name);
  for (const { name, statements } of migrations()) {
    if (applied.has(name)) {
      continue;
    }
    if (unrecorded) {
      // oxlint-disable-next-line no-await-in-loop -- migrations run in order
      await replay(d1, statements);
      // oxlint-disable-next-line no-await-in-loop -- migrations run in order
      await record(name).run();
    } else {
      // oxlint-disable-next-line no-await-in-loop -- migrations run in order
      await d1.batch([
        ...statements.map((statement) => d1.prepare(statement)),
        record(name),
      ]);
    }
  }
};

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
  await migrate(d1);
  return { d1, db: createDb({ DB: d1 }), dispose: () => mf.dispose() };
};
