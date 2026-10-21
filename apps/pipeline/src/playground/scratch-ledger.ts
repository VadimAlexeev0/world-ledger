import { migrate } from "@world-ledger/db/migrate";
import { MIGRATIONS } from "@world-ledger/db/migrations.gen";
import { DurableObject } from "cloudflare:workers";

import type { ScratchLedgerRpc, SeedReport } from "../rpc";
import { runStatement, scratchD1 } from "./scratch-d1";
import type { SqlValue, Statement, StatementResult } from "./scratch-d1";
import { SNAPSHOT_TABLES, snapshotKey } from "./snapshot";
import type { TableDump } from "./snapshot";

// A playground column's own ledger (PLAYGROUND-PLAN.md §3.2): SQLite in a Durable Object, at the
// newest schema, loaded from a snapshot of production's ledger. The store runs on it through the
// D1-shaped binding in scratch-d1.ts; nothing here reaches production's D1.

// Bound values per statement, as D1 allows.
const MAX_PARAMS = 100;
// Where the ledger keeps its seeding's report, beside its tables.
const SEEDED = "seeded";

/** Every row of a table's dump, in statements of as many rows as the bound values allow. */
const insertAll = (sql: SqlStorage, table: string, dump: TableDump) => {
  const { columns, rows } = dump;
  if (rows.length === 0 || columns.length === 0) {
    return;
  }
  const perStatement = Math.max(1, Math.floor(MAX_PARAMS / columns.length));
  const names = columns.map((c) => `"${c}"`).join(", ");
  const placeholders = `(${columns.map(() => "?").join(", ")})`;
  for (let i = 0; i < rows.length; i += perStatement) {
    const chunk = rows.slice(i, i + perStatement);
    sql.exec(
      `insert into "${table}" (${names}) values ${chunk.map(() => placeholders).join(", ")}`,
      // Snapshot values are JSON: strings, numbers and nulls.
      ...(chunk.flat() as SqlValue[])
    );
  }
};

export class ScratchLedger
  extends DurableObject<Env>
  implements ScratchLedgerRpc
{
  query(statement: Statement): StatementResult {
    return runStatement(this.ctx.storage.sql, statement);
  }

  /** A batch is one transaction, as on D1. */
  batch(statements: Statement[]): StatementResult[] {
    return this.ctx.storage.transactionSync(() =>
      statements.map((statement) =>
        runStatement(this.ctx.storage.sql, statement)
      )
    );
  }

  /**
   * The newest schema, then every table of the snapshot, each in one transaction. Seeding again
   * answers with the first seeding's report, so a retried step never loads the rows twice.
   */
  async seed(snapshotId: string): Promise<SeedReport> {
    const done = await this.ctx.storage.get<SeedReport>(SEEDED);
    if (done) {
      return done;
    }
    const started = Date.now();
    await migrate(scratchD1(this), MIGRATIONS);
    const migrated = Date.now();
    const tables: Record<string, number> = {};
    for (const table of SNAPSHOT_TABLES) {
      // oxlint-disable-next-line no-await-in-loop -- parents load before children
      const object = await this.env.DOCUMENTS.get(
        snapshotKey(snapshotId, table)
      );
      if (!object) {
        throw new Error(`Snapshot ${snapshotId} has no ${table}`);
      }
      // oxlint-disable-next-line no-await-in-loop -- parents load before children
      const dump = await object.json<TableDump>();
      this.ctx.storage.transactionSync(() =>
        insertAll(this.ctx.storage.sql, table, dump)
      );
      tables[table] = dump.rows.length;
    }
    const report = {
      tables,
      migrateMs: migrated - started,
      loadMs: Date.now() - migrated,
      bytes: this.ctx.storage.sql.databaseSize,
    };
    await this.ctx.storage.put(SEEDED, report);
    return report;
  }

  /** Empties the ledger when its column is done with it. */
  async wipe(): Promise<void> {
    await this.ctx.storage.deleteAll();
  }
}
