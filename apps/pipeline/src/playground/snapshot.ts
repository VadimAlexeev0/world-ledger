// A snapshot of production's ledger for the playground (PLAYGROUND-PLAN.md §3.2): the tables a run
// reads, copied from D1 to R2 once per comparison, so every column starts from the same ledger even
// while production writes. Read in pages by rowid, so a reader's page never waits long behind it
// (FINDINGS.md §4, 21 Oct). Accounts, invites, settings and capture runs are never copied.

// Parents before children, as the foreign keys run: sources and documents, then the ledger, then
// the search index, which the scratch ledger fills as it is (its FTS table has no foreign keys).
export const SNAPSHOT_TABLES = [
  "source",
  "document",
  "entity",
  "entity_alias",
  "topic",
  "story",
  "story_topic",
  "story_link",
  "event",
  "event_entity",
  "event_link",
  "claim",
  "assertion",
  "assessment",
  "claim_relation",
  "relation",
  "relation_claim",
  "marker",
  "correction",
  "edition",
  "change",
  "feed_entry",
  "agent_session",
  "agent_turn",
  "story_card",
  "search",
] as const;
export type SnapshotTable = (typeof SNAPSHOT_TABLES)[number];

// Rows per read: small enough that each read takes milliseconds.
const PAGE = 500;
const PREFIX = "playground/snapshots";

export interface TableDump {
  columns: string[];
  rows: unknown[][];
}

export interface SnapshotManifest {
  id: string;
  at: number;
  tables: Record<string, number>;
  bytes: number;
  ms: number;
}

export const snapshotKey = (id: string, table: string) =>
  `${PREFIX}/${id}/${table}.json`;
export const manifestKey = (id: string) => `${PREFIX}/${id}/manifest.json`;
/** The snapshot of a column's ledger as its reader left it. */
export const filedSnapshotId = (columnId: string) => `${columnId}-filed`;

// The FTS table's columns are named; every other table is read whole.
const selectOf = (table: SnapshotTable) =>
  table === "search"
    ? `select rowid as _rowid, kind, id, text from search where rowid > ? order by rowid limit ${PAGE}`
    : `select rowid as _rowid, * from "${table}" where rowid > ? order by rowid limit ${PAGE}`;

/** One table, page by page; the first column of each row is its rowid, dropped from the dump. */
const dumpTable = async (
  d1: D1Database,
  table: SnapshotTable
): Promise<TableDump> => {
  let columns: string[] = [];
  const rows: unknown[][] = [];
  let after = 0;
  for (;;) {
    // oxlint-disable-next-line no-await-in-loop -- pages run one after another, by design
    const [names, ...page] = await d1
      .prepare(selectOf(table))
      .bind(after)
      .raw({ columnNames: true });
    if (!names || page.length === 0) {
      break;
    }
    columns = names.slice(1).map(String);
    for (const row of page) {
      rows.push(row.slice(1));
    }
    after = Number(page.at(-1)?.[0] ?? after);
    if (page.length < PAGE) {
      break;
    }
  }
  return { columns, rows };
};

/** Copies the ledger to R2 under a new snapshot ID and says what it copied. */
export const snapshotLedger = async (
  d1: D1Database,
  bucket: R2Bucket,
  id: string,
  now: () => number = Date.now
): Promise<SnapshotManifest> => {
  const started = now();
  const tables: Record<string, number> = {};
  let bytes = 0;
  for (const table of SNAPSHOT_TABLES) {
    // oxlint-disable-next-line no-await-in-loop -- one table at a time keeps D1 free for readers
    const dump = await dumpTable(d1, table);
    const body = JSON.stringify(dump);
    // oxlint-disable-next-line no-await-in-loop -- written as it is read
    await bucket.put(snapshotKey(id, table), body);
    tables[table] = dump.rows.length;
    bytes += body.length;
  }
  const manifest = { id, at: started, tables, bytes, ms: now() - started };
  await bucket.put(manifestKey(id), JSON.stringify(manifest));
  return manifest;
};
