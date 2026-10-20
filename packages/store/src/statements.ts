import type { Database } from "@world-ledger/db";
import { sql } from "drizzle-orm";
import type { InferInsertModel, SQL } from "drizzle-orm";
import type { BatchItem } from "drizzle-orm/batch";
import type { SQLiteTable } from "drizzle-orm/sqlite-core";

// Writes are planned as statements and run as one D1 batch, which is one transaction.

export type Statement = BatchItem<"sqlite">;

// D1 binds at most 100 parameters per statement.
const MAX_PARAMS = 100;

/** Rows inserted in as few statements as the parameter limit allows. */
export const insertRows = <T extends SQLiteTable>(
  db: Database,
  table: T,
  rows: InferInsertModel<T>[],
  { ignore = false } = {}
): Statement[] => {
  const build = (chunk: InferInsertModel<T>[]): Statement => {
    const insert = db.insert(table).values(chunk as never);
    return (ignore ? insert.onConflictDoNothing() : insert) as Statement;
  };
  const statements: Statement[] = [];
  let chunk: InferInsertModel<T>[] = [];
  let params = 0;
  for (const row of rows) {
    const n = db
      .insert(table)
      .values(row as never)
      .toSQL().params.length;
    if (chunk.length > 0 && params + n > MAX_PARAMS) {
      statements.push(build(chunk));
      chunk = [];
      params = 0;
    }
    chunk.push(row);
    params += n;
  }
  if (chunk.length > 0) {
    statements.push(build(chunk));
  }
  return statements;
};

export const runBatch = async (
  db: Database,
  statements: Statement[]
): Promise<void> => {
  const [first, ...rest] = statements;
  if (first) {
    await db.batch([first, ...rest]);
  }
};

/** A list bound as one JSON parameter, for `in (...)`: D1's parameter limit never applies. */
export const inList = (values: readonly string[]): SQL =>
  sql`(select value from json_each(${JSON.stringify(values)}))`;
