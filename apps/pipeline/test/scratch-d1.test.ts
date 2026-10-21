import { DatabaseSync } from "node:sqlite";
import type { SQLInputValue } from "node:sqlite";

import { createDb } from "@world-ledger/db";
import type { LocalD1 } from "@world-ledger/db/local";
import { localD1, migrationsOnDisk } from "@world-ledger/db/local";
import { migrate } from "@world-ledger/db/migrate";
import { MIGRATIONS } from "@world-ledger/db/migrations.gen";
import { fileDocument } from "@world-ledger/store/filing/file";
import { describe, expect, it } from "vitest";

import {
  filingOf,
  loadFixture,
  seedDocument,
} from "../../../packages/store/test/helpers";
import { scratchD1 } from "../src/playground/scratch-d1";
import type {
  ScratchSql,
  Statement,
  StatementResult,
} from "../src/playground/scratch-d1";
import {
  SNAPSHOT_TABLES,
  snapshotKey,
  snapshotLedger,
} from "../src/playground/snapshot";
import type { TableDump } from "../src/playground/snapshot";

// The scratch ledger's D1-shaped binding (PLAYGROUND-PLAN.md §3.2) on Node's SQLite, standing in
// for a Durable Object's: the store's own filing code must leave the same ledger through it as
// through D1. Production's Durable Object is checked by the playground's first run.

const valueOf = (value: Statement["params"][number]): SQLInputValue =>
  value instanceof ArrayBuffer ? new Uint8Array(value) : value;

/** Statements on Node's SQLite, answered as the Durable Object answers them. */
const nodeSql = (db: DatabaseSync): ScratchSql => {
  const run = (statement: Statement): StatementResult => {
    const prepared = db.prepare(statement.sql);
    const params = statement.params.map(valueOf);
    if (statement.mode === "raw") {
      prepared.setReturnArrays(true);
      return {
        rows: prepared.all(...params),
        changes: 0,
        columns: prepared.columns().map((c) => c.name),
      };
    }
    const rows = prepared.all(...params).map((row) => ({ ...row }));
    return {
      rows: statement.mode === "first" ? rows.slice(0, 1) : rows,
      changes: 0,
    };
  };
  return {
    query: run,
    batch: (statements) => {
      db.exec("begin");
      try {
        const results = statements.map(run);
        db.exec("commit");
        return results;
      } catch (error) {
        db.exec("rollback");
        throw error;
      }
    },
  };
};

const scratch = async (): Promise<LocalD1> => {
  const d1 = scratchD1(nodeSql(new DatabaseSync(":memory:")));
  await migrate(d1, MIGRATIONS);
  return { d1, db: createDb({ DB: d1 }), dispose: async () => {} };
};

/** How many rows each snapshotted table holds. */
const countsOf = async ({ d1 }: LocalD1) => {
  const counts: Record<string, number> = {};
  for (const table of SNAPSHOT_TABLES) {
    // oxlint-disable-next-line no-await-in-loop -- one count after another
    const row = await d1
      .prepare(`select count(*) as n from "${table}"`)
      .first<{ n: number }>();
    counts[table] = row?.n ?? 0;
  }
  return counts;
};

// Two documents (the Mada Masr fixtures are one document, read by two models).
const FIXTURES = ["anadolu-haiku", "mada-masr-muse"] as const;

const fileAll = async (ledger: LocalD1) => {
  for (const name of FIXTURES) {
    const fixture = loadFixture(name);
    // oxlint-disable-next-line no-await-in-loop -- filings go one at a time, as the writer files them
    await seedDocument(ledger, fixture);
    // oxlint-disable-next-line no-await-in-loop -- filings go one at a time, as the writer files them
    const outcome = await fileDocument(ledger.db, filingOf(fixture));
    expect(outcome).toHaveProperty("receipt");
  }
};

describe("the scratch ledger's binding", () => {
  it("bundles every migration", () => {
    expect(MIGRATIONS).toEqual(migrationsOnDisk());
  });

  it("files the fixtures into the same ledger as D1 does", async () => {
    const d1 = await localD1();
    const mine = await scratch();
    try {
      await fileAll(d1);
      await fileAll(mine);
      const [expected, actual] = await Promise.all([
        countsOf(d1),
        countsOf(mine),
      ]);
      expect(actual).toEqual(expected);
      expect(actual.claim).toBeGreaterThan(0);
    } finally {
      await d1.dispose();
    }
  });

  it("finds by full-text search", async () => {
    const mine = await scratch();
    await fileAll(mine);
    const { results } = await mine.d1
      .prepare("select kind, id from search where search match ? limit 5")
      .bind("Netanyahu")
      .all<{ kind: string; id: string }>();
    expect(results.length).toBeGreaterThan(0);
  });

  it("snapshots a scratch ledger whole, as the advisor's rounds start from one", async () => {
    const mine = await scratch();
    await fileAll(mine);
    const objects = new Map<string, string>();
    const bucket = {
      put: (key: string, body: string) => {
        objects.set(key, body);
        return Promise.resolve(null);
      },
    } as unknown as R2Bucket;
    const manifest = await snapshotLedger(mine.d1, bucket, "pgc_test-filed");
    expect(manifest.tables).toEqual(await countsOf(mine));
    const claims = JSON.parse(
      objects.get(snapshotKey("pgc_test-filed", "claim")) ?? "{}"
    ) as TableDump;
    expect(claims.columns).toContain("id");
    expect(claims.columns).not.toContain("_rowid");
    expect(claims.rows.length).toBe(manifest.tables.claim);
  });

  it("refuses a value SQLite cannot store, as D1 does", () => {
    expect(() =>
      scratchD1(nodeSql(new DatabaseSync(":memory:")))
        .prepare("select ?")
        .bind({ not: "storable" })
    ).toThrow(TypeError);
  });
});
