// Saved ledgers (design.md §13.7): the whole ledger copied to R2 under a name, so the owner can
// start fresh and later go back (owner, 8 Dec 2026: "make sure we have backups and they are within
// application so I can switch freely and later can change again"). Each table is written in parts
// of a few thousand rows, so neither a save nor a restore holds a large table in memory, and each
// part is a step of its own in the LedgerJob Workflow.
//
// The source registry is not part of a ledger: it holds the owner's pause choices and is synced from
// code. Accounts, settings, prompts, the owner's cases and the playground stay too.

// Parents before children, as the foreign keys run; emptied in the reverse order.
export const LEDGER_TABLES = [
  "document",
  "document_sketch",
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
export type LedgerTable = (typeof LEDGER_TABLES)[number];

// Rows per read; small enough that each read takes milliseconds (findings.md §4, 21 Oct).
const PAGE = 500;
// Rows per stored part.
export const PART_ROWS = 2500;
// D1 binds at most 100 values to one statement.
const MAX_BOUND = 100;
// Statements per D1 batch.
const BATCH = 50;
// Rows deleted per statement, so no one delete holds the database for long.
const DELETE_ROWS = 2000;

const PREFIX = "ledgers";

export interface TablePart {
  columns: string[];
  rows: unknown[][];
}

export interface LedgerManifest {
  id: string;
  name: string;
  at: number;
  // Rows and parts per table.
  tables: Record<string, { rows: number; parts: number }>;
  bytes: number;
}

export const partKey = (id: string, table: string, part: number) =>
  `${PREFIX}/${id}/${table}/${part}.json`;
const manifestKey = (id: string) => `${PREFIX}/${id}/manifest.json`;

// The FTS table's columns are named; every other table is read whole.
const selectOf = (table: LedgerTable) =>
  table === "search"
    ? `select rowid as _rowid, kind, id, text from search where rowid > ? order by rowid limit ${PAGE}`
    : `select rowid as _rowid, * from "${table}" where rowid > ? order by rowid limit ${PAGE}`;

/** Copies one table to R2 in parts and says how many rows, parts and bytes it wrote. */
export const saveTable = async (
  d1: D1Database,
  bucket: R2Bucket,
  id: string,
  table: LedgerTable
): Promise<{ rows: number; parts: number; bytes: number }> => {
  let columns: string[] = [];
  let buffer: unknown[][] = [];
  let rows = 0;
  let parts = 0;
  let bytes = 0;
  const flush = async () => {
    const body = JSON.stringify({ columns, rows: buffer });
    await bucket.put(partKey(id, table, parts), body);
    parts += 1;
    bytes += body.length;
    buffer = [];
  };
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
      buffer.push(row.slice(1));
    }
    rows += page.length;
    after = Number(page.at(-1)?.[0] ?? after);
    if (buffer.length >= PART_ROWS) {
      // oxlint-disable-next-line no-await-in-loop -- written as it is read
      await flush();
    }
    if (page.length < PAGE) {
      break;
    }
  }
  if (buffer.length > 0) {
    await flush();
  }
  return { rows, parts, bytes };
};

export const writeManifest = async (
  bucket: R2Bucket,
  manifest: LedgerManifest
) => {
  await bucket.put(manifestKey(manifest.id), JSON.stringify(manifest));
};

export const readManifest = async (
  bucket: R2Bucket,
  id: string
): Promise<LedgerManifest | null> => {
  const object = await bucket.get(manifestKey(id));
  return object ? ((await object.json()) as LedgerManifest) : null;
};

/** Every saved ledger, newest first. */
export const listLedgers = async (
  bucket: R2Bucket
): Promise<LedgerManifest[]> => {
  const keys: string[] = [];
  let cursor: string | undefined;
  do {
    // oxlint-disable-next-line no-await-in-loop -- R2 lists a page at a time
    const page = await bucket.list({ prefix: `${PREFIX}/`, cursor });
    keys.push(
      ...page.objects
        .map((o) => o.key)
        .filter((k) => k.endsWith("/manifest.json"))
    );
    cursor = page.truncated ? page.cursor : undefined;
  } while (cursor);
  const manifests = await Promise.all(
    keys.map(async (key) => {
      const object = await bucket.get(key);
      return object ? ((await object.json()) as LedgerManifest) : null;
    })
  );
  return manifests
    .filter((m): m is LedgerManifest => m !== null)
    .toSorted((a, b) => b.at - a.at);
};

/** Empties one table a slice at a time; says how many rows went. */
export const emptyTable = async (
  d1: D1Database,
  table: LedgerTable
): Promise<number> => {
  let removed = 0;
  for (;;) {
    // oxlint-disable-next-line no-await-in-loop -- slices run one after another, by design
    const result = await d1
      .prepare(
        `delete from "${table}" where rowid in (select rowid from "${table}" limit ${DELETE_ROWS})`
      )
      .run();
    const changes = result.meta.changes ?? 0;
    removed += changes;
    if (changes < DELETE_ROWS) {
      return removed;
    }
  }
};

/** Writes one stored part back into its table. */
export const restorePart = async (
  d1: D1Database,
  bucket: R2Bucket,
  id: string,
  table: LedgerTable,
  part: number
): Promise<number> => {
  const object = await bucket.get(partKey(id, table, part));
  if (!object) {
    throw new Error(`Saved ledger ${id} has no part ${part} of ${table}`);
  }
  const { columns, rows } = (await object.json()) as TablePart;
  if (rows.length === 0) {
    return 0;
  }
  const perStatement = Math.max(1, Math.floor(MAX_BOUND / columns.length));
  const names = columns.map((c) => `"${c}"`).join(", ");
  const placeholders = `(${columns.map(() => "?").join(", ")})`;
  const statements: D1PreparedStatement[] = [];
  for (let i = 0; i < rows.length; i += perStatement) {
    const chunk = rows.slice(i, i + perStatement);
    statements.push(
      d1
        .prepare(
          `insert into "${table}" (${names}) values ${chunk.map(() => placeholders).join(", ")}`
        )
        .bind(...chunk.flat())
    );
  }
  for (let i = 0; i < statements.length; i += BATCH) {
    // oxlint-disable-next-line no-await-in-loop -- batches in turn, as D1 serves writes one at a time
    await d1.batch(statements.slice(i, i + BATCH));
  }
  return rows.length;
};

/** The ledger's size as the console shows it. */
export const ledgerCounts = (tables: LedgerManifest["tables"]) => ({
  stories: tables.story?.rows ?? 0,
  claims: tables.claim?.rows ?? 0,
  entities: tables.entity?.rows ?? 0,
  documents: tables.document?.rows ?? 0,
});
