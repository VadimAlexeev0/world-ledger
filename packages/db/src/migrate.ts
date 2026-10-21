// Bringing a database other than production's D1 up to the newest schema: the local stack's D1 and
// the playground's scratch ledgers (PLAYGROUND-PLAN.md §3.2). Production's D1 keeps its own record
// and is migrated on deploy. Runs anywhere a D1-shaped binding does, Workers included.

export interface Migration {
  name: string;
  statements: string[];
}

export const BREAKPOINT = "--> statement-breakpoint";

/** A migration file's statements, as drizzle-kit separates them. */
export const statementsOf = (sql: string): string[] =>
  sql
    .split(BREAKPOINT)
    .map((statement) => statement.trim())
    .filter(Boolean);

// Which migrations a database has had.
const APPLIED_TABLE = "local_migration";
// What a statement says when a database already has what it makes.
const ALREADY_THERE = /already exists|duplicate column name/u;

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
export const migrate = async (
  d1: D1Database,
  migrations: readonly Migration[]
): Promise<void> => {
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
  for (const { name, statements } of migrations) {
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
