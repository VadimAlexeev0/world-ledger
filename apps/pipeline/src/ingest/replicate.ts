import { createDb } from "@world-ledger/db";
import type { Database } from "@world-ledger/db";
import type { LedgerVersion } from "@world-ledger/db/ledgers";
import { chunk } from "@world-ledger/db/limits";
import { EXPIRED_REASON, TRIAGE_REASON_PREFIX } from "@world-ledger/db/reasons";
import { ledgerVersion } from "@world-ledger/db/schema/app";
import { document, source } from "@world-ledger/db/schema/ingest";
import type { DocumentStatus } from "@world-ledger/db/schema/ingest";
import {
  and,
  asc,
  eq,
  getTableColumns,
  gt,
  gte,
  lt,
  or,
  sql,
} from "drizzle-orm";
import type { BatchItem } from "drizzle-orm/batch";

/**
 * Sources and documents live in the core database, where ingestion writes them. A version past
 * the primary keeps a copy of both, so its pages and pipeline read the same joins as the
 * primary's; only the version's own processing state differs (AGENTIC-PLAN §2).
 */

type DocumentRow = typeof document.$inferSelect;

// D1 binds at most 100 parameters per statement, one per column of each row inserted.
const MAX_PARAMS = 100;
const rowsPerStatement = (table: typeof document | typeof source) =>
  Math.floor(MAX_PARAMS / Object.keys(getTableColumns(table)).length);
const DOCUMENT_ROWS = rowsPerStatement(document);
const SOURCE_ROWS = rowsPerStatement(source);
const STATEMENTS_PER_BATCH = 50;
const REPLICATE_LIMIT = 1000;
// A row written moments ago may not be visible yet; the watermark never passes such a row.
const SETTLE_MS = 30_000;

const PROCESSED: ReadonlySet<DocumentStatus> = new Set<DocumentStatus>([
  "queued",
  "processing",
  "processed",
  "failed",
]);

const isProcessingSkip = (reason: string | null) =>
  reason === EXPIRED_REASON ||
  (reason?.startsWith(TRIAGE_REASON_PREFIX) ?? false);

/**
 * A document as another version first sees it. The core also holds the primary version's
 * processing, so a document the primary took past capture is, to any other version, captured.
 */
export const asCaptured = (row: DocumentRow): DocumentRow => {
  const processed =
    PROCESSED.has(row.status) ||
    (row.status === "skipped" && isProcessingSkip(row.failureReason));
  return {
    ...row,
    status: processed ? "fetched" : row.status,
    failureReason: processed ? null : row.failureReason,
    triage: null,
    processedAt: null,
  };
};

// Capture moves on (a link is fetched, a page found to be furniture) until the version's own
// processing starts; from then on its status is the version's.
const capturePending = sql`${document.status} in ('discovered', 'scrape_failed', 'fetched')`;
const fromCore = (column: string) => sql.raw(`excluded.${column}`);
const whilePending = (column: string, own: unknown) =>
  sql`case when ${capturePending} then ${fromCore(column)} else ${own} end`;

const runBatches = async (db: Database, statements: BatchItem<"sqlite">[]) => {
  for (const part of chunk(statements, STATEMENTS_PER_BATCH)) {
    // oxlint-disable-next-line no-await-in-loop -- one D1 batch at a time keeps each under its limits
    await db.batch(part as [BatchItem<"sqlite">, ...BatchItem<"sqlite">[]]);
  }
};

const upsertDocuments = (db: Database, rows: DocumentRow[]) =>
  runBatches(
    db,
    chunk(rows.map(asCaptured), DOCUMENT_ROWS).map((part) =>
      db
        .insert(document)
        .values(part)
        .onConflictDoUpdate({
          target: document.id,
          set: {
            url: fromCore("url"),
            title: fromCore("title"),
            byline: fromCore("byline"),
            language: fromCore("language"),
            publishedAt: fromCore("published_at"),
            fetchAttempts: fromCore("fetch_attempts"),
            bodyKey: fromCore("body_key"),
            bodyChars: fromCore("body_chars"),
            bodyHash: fromCore("body_hash"),
            fetchedAt: fromCore("fetched_at"),
            status: whilePending("status", document.status),
            failureReason: whilePending(
              "failure_reason",
              document.failureReason
            ),
            updatedAt: whilePending("updated_at", document.updatedAt),
          },
        })
    )
  );

/** Copies every source, so a version's joins and its Sources page match the core's. */
export const replicateSources = async (core: Database, db: Database) => {
  const rows = await core.select().from(source);
  await runBatches(
    db,
    chunk(rows, SOURCE_ROWS).map((part) =>
      db
        .insert(source)
        .values(part)
        .onConflictDoUpdate({
          target: source.id,
          set: {
            name: fromCore("name"),
            homepage: fromCore("homepage"),
            kind: fromCore("kind"),
            originGroup: fromCore("origin_group"),
            bloc: fromCore("bloc"),
            country: fromCore("country"),
            language: fromCore("language"),
            feeds: fromCore("feeds"),
            fetchMode: fromCore("fetch_mode"),
            active: fromCore("active"),
            paused: fromCore("paused"),
            updatedAt: fromCore("updated_at"),
          },
        })
    )
  );
};

/**
 * Copies the core documents changed since the version's watermark, oldest change first, and
 * moves the watermark past them. Returns how many were copied; a full page means more wait.
 */
export const replicateDocuments = async (
  core: Database,
  db: Database,
  version: LedgerVersion,
  now = Date.now()
): Promise<number> => {
  const since = new Date(version.copiedAt);
  const rows = await core
    .select()
    .from(document)
    .where(
      and(
        gte(document.discoveredAt, version.startsAt),
        lt(document.updatedAt, new Date(now - SETTLE_MS)),
        or(
          gt(document.updatedAt, since),
          and(eq(document.updatedAt, since), gt(document.id, version.copiedId))
        )
      )
    )
    .orderBy(asc(document.updatedAt), asc(document.id))
    .limit(REPLICATE_LIMIT);
  const last = rows.at(-1);
  if (!last) {
    return 0;
  }
  await upsertDocuments(db, rows);
  await core
    .update(ledgerVersion)
    .set({ copiedAt: last.updatedAt.getTime(), copiedId: last.id })
    .where(eq(ledgerVersion.slot, version.slot));
  return rows.length;
};

/** Copies one document at once, so a version can process it as soon as it is captured. */
export const replicateDocument = async (
  core: Database,
  versions: { version: LedgerVersion; env: Env }[],
  documentId: string
) => {
  const [row] = await core
    .select()
    .from(document)
    .where(eq(document.id, documentId))
    .limit(1);
  if (!row) {
    return;
  }
  await Promise.all(
    versions
      .filter(({ version }) => row.discoveredAt >= version.startsAt)
      .map(({ env }) => upsertDocuments(createDb(env), [row]))
  );
};
