import { localD1 } from "@world-ledger/db/local";
import type { LocalD1 } from "@world-ledger/db/local";
import { document, source } from "@world-ledger/db/schema/ingest";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import {
  LEDGER_TABLES,
  PART_ROWS,
  emptyTable,
  listLedgers,
  restorePart,
  saveTable,
  writeManifest,
} from "../src/ledgers/snapshots";
import type { LedgerManifest } from "../src/ledgers/snapshots";

// Saved ledgers (design.md §13.7): a ledger written to R2 in parts, emptied, and written back
// leaves every row as it was; the source registry is not part of it.

let local: LocalD1;

beforeEach(async () => {
  local = await localD1();
});

afterEach(async () => {
  await local.dispose();
});

/** Enough of R2 for the snapshot code: put, get, list. */
const memoryBucket = () => {
  const objects = new Map<string, string>();
  return {
    objects,
    bucket: {
      put: (key: string, body: string) => {
        objects.set(key, body);
        return Promise.resolve();
      },
      get: (key: string) => {
        const body = objects.get(key);
        return Promise.resolve(
          body === undefined
            ? null
            : { json: () => Promise.resolve(JSON.parse(body) as unknown) }
        );
      },
      list: ({ prefix }: { prefix: string }) =>
        Promise.resolve({
          objects: [...objects.keys()]
            .filter((k) => k.startsWith(prefix))
            .map((key) => ({ key })),
          truncated: false,
        }),
    } as unknown as R2Bucket,
  };
};

const seed = async () => {
  await local.db.insert(source).values({
    id: "bbc",
    name: "BBC News",
    homepage: "https://bbc.co.uk",
    kind: "public_broadcaster",
    originGroup: "bbc",
    bloc: "west",
    country: "GB",
    language: "en",
    feeds: [],
  });
  await local.db.insert(document).values({
    id: "doc_1",
    sourceId: "bbc",
    url: "https://bbc.co.uk/1",
    fingerprint: "f1",
    title: "Talks resume",
    status: "fetched",
  });
  // More search rows than one part holds, so the table is saved and restored in two.
  const statements = Array.from({ length: PART_ROWS + 10 }, (_, i) =>
    local.d1
      .prepare("insert into search (kind, id, text) values (?, ?, ?)")
      .bind("entity", `ent_${i}`, `Name ${i}`)
  );
  for (let i = 0; i < statements.length; i += 100) {
    // oxlint-disable-next-line no-await-in-loop -- batches in turn
    await local.d1.batch(statements.slice(i, i + 100));
  }
};

const count = async (table: string) => {
  const row = await local.d1
    .prepare(`select count(*) as n from "${table}"`)
    .first<{ n: number }>();
  return row?.n ?? 0;
};

describe("saved ledgers", () => {
  it("save, empty and restore leave every row as it was, and the sources stay", async () => {
    await seed();
    const { bucket } = memoryBucket();
    const tables: LedgerManifest["tables"] = {};
    for (const table of LEDGER_TABLES) {
      // oxlint-disable-next-line no-await-in-loop -- in turn, as the Workflow runs them
      const saved = await saveTable(local.d1, bucket, "led_1", table);
      tables[table] = { rows: saved.rows, parts: saved.parts };
    }
    await writeManifest(bucket, {
      id: "led_1",
      name: "October 2026",
      at: 1,
      tables,
      bytes: 0,
    });
    expect(tables.search).toEqual({ rows: PART_ROWS + 10, parts: 2 });
    expect(tables.document).toEqual({ rows: 1, parts: 1 });

    for (const table of LEDGER_TABLES.toReversed()) {
      // oxlint-disable-next-line no-await-in-loop -- children before parents
      await emptyTable(local.d1, table);
    }
    expect(await count("document")).toBe(0);
    expect(await count("search")).toBe(0);
    expect(await count("source")).toBe(1);

    for (const table of LEDGER_TABLES) {
      for (let part = 0; part < (tables[table]?.parts ?? 0); part += 1) {
        // oxlint-disable-next-line no-await-in-loop -- parents before children
        await restorePart(local.d1, bucket, "led_1", table, part);
      }
    }
    expect(await count("search")).toBe(PART_ROWS + 10);
    const doc = await local.d1
      .prepare("select title, source_id from document where id = 'doc_1'")
      .first();
    expect(doc).toEqual({ title: "Talks resume", source_id: "bbc" });
    const ledgers = await listLedgers(bucket);
    expect(ledgers.map((l) => l.name)).toEqual(["October 2026"]);
    // Writes a few thousand rows through local D1, slow when every workspace tests at once.
  }, 180_000);
});
