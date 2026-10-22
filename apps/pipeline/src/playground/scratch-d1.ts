// A D1-shaped binding over a scratch ledger's SQLite (PLAYGROUND-PLAN.md §3.2), so `createDb` and
// every store function run on it unchanged. Statements are plain data, so they cross the Durable
// Object's RPC boundary as they are; inside the object they run on its own storage. Only what
// drizzle's D1 driver and the migrator call is here: prepare, bind, all, raw, first, run, batch.

export type SqlValue = string | number | null | ArrayBuffer;

export type Mode = "all" | "raw" | "first" | "run";

export interface Statement {
  sql: string;
  params: SqlValue[];
  mode: Mode;
}

export interface StatementResult {
  // Rows as objects, or as arrays in column order for `raw`.
  rows: unknown[];
  changes: number;
  // For `raw`: the columns' names, in that order.
  columns?: string[];
}

/** Where statements run: the Durable Object itself, or a stub that reaches it. */
export interface ScratchSql {
  query: (statement: Statement) => StatementResult | Promise<StatementResult>;
  batch: (
    statements: Statement[]
  ) => StatementResult[] | Promise<StatementResult[]>;
}

// How much of a failed statement its error shows.
const SQL_SHOWN = 160;

/** Runs one statement on a Durable Object's SQLite, as D1 would answer it. */
export const runStatement = (
  sql: SqlStorage,
  statement: Statement
): StatementResult => {
  let cursor: SqlStorageCursor<Record<string, SqlStorageValue>>;
  try {
    cursor = sql.exec(statement.sql, ...statement.params);
  } catch (error) {
    // Which statement failed, and with how many values: SQLite's own message names neither.
    const text = statement.sql.replaceAll(/\s+/gu, " ").slice(0, SQL_SHOWN);
    throw new Error(
      `${error instanceof Error ? error.message : String(error)} [${statement.params.length} values] ${text}`,
      { cause: error }
    );
  }
  if (statement.mode === "raw") {
    const rows = [...cursor.raw()];
    return { rows, changes: cursor.rowsWritten, columns: cursor.columnNames };
  }
  const rows = cursor.toArray();
  return {
    rows: statement.mode === "first" ? rows.slice(0, 1) : rows,
    changes: cursor.rowsWritten,
  };
};

/** A bound value as SQLite takes it; D1 refuses what it cannot store, and so does this. */
const toSql = (value: unknown): SqlValue => {
  if (value === null) {
    return null;
  }
  if (typeof value === "string" || typeof value === "number") {
    return value;
  }
  if (typeof value === "boolean") {
    return value ? 1 : 0;
  }
  if (typeof value === "bigint") {
    return Number(value);
  }
  if (value instanceof ArrayBuffer) {
    return value;
  }
  if (ArrayBuffer.isView(value)) {
    return value.buffer.slice(
      value.byteOffset,
      value.byteOffset + value.byteLength
    ) as ArrayBuffer;
  }
  throw new TypeError(`Type '${typeof value}' not supported for a bound value`);
};

const d1Result = (result: StatementResult) => ({
  success: true as const,
  results: result.rows,
  meta: {
    changes: result.changes,
    changed_db: result.changes > 0,
    duration: 0,
    last_row_id: 0,
    rows_read: 0,
    rows_written: result.changes,
    size_after: 0,
  },
});

class ScratchStatement {
  private readonly db: ScratchSql;
  private readonly sql: string;
  private readonly params: SqlValue[];

  constructor(db: ScratchSql, sql: string, params: SqlValue[] = []) {
    this.db = db;
    this.sql = sql;
    this.params = params;
  }

  bind(...values: unknown[]): ScratchStatement {
    return new ScratchStatement(this.db, this.sql, values.map(toSql));
  }

  statement(mode: Mode): Statement {
    return { sql: this.sql, params: this.params, mode };
  }

  private execute(mode: Mode): Promise<StatementResult> {
    return Promise.resolve(this.db.query(this.statement(mode)));
  }

  async all() {
    return d1Result(await this.execute("all"));
  }

  async raw(options?: { columnNames?: boolean }) {
    const { rows, columns } = await this.execute("raw");
    return options?.columnNames ? [columns ?? [], ...rows] : rows;
  }

  async first(column?: string) {
    const { rows } = await this.execute("first");
    const [row] = rows as Record<string, unknown>[];
    if (!row) {
      return null;
    }
    return column === undefined ? row : (row[column] ?? null);
  }

  async run() {
    return d1Result(await this.execute("run"));
  }
}

/**
 * The binding: what `createDb({ DB })` takes. It is cast to D1Database because it answers only
 * what drizzle and the migrator ask; a call outside that set fails loudly.
 */
export const scratchD1 = (db: ScratchSql): D1Database => {
  const binding = {
    prepare: (sql: string) => new ScratchStatement(db, sql),
    batch: async (statements: ScratchStatement[]) => {
      const results = await db.batch(statements.map((s) => s.statement("all")));
      return results.map(d1Result);
    },
    exec: async (sql: string) => {
      await db.query({ sql, params: [], mode: "run" });
      return { count: 1, duration: 0 };
    },
  };
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- a structural stand-in for the subset drizzle uses
  return binding as unknown as D1Database;
};
