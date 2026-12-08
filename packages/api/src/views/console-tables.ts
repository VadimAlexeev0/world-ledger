import type { Database } from "@world-ledger/db";
import { document, ingestRun, source } from "@world-ledger/db/schema/ingest";
import { agentSession, agentTurn } from "@world-ledger/db/schema/ledger";
import { agents, sessionStatuses } from "@world-ledger/domain/vocabulary";
import { and, count, desc, eq, gte, inArray, max, sql } from "drizzle-orm";
import type { SQL } from "drizzle-orm";
import { z } from "zod";

import { chunked, nameRefs, ref, refSchema } from "./console-audit";

// The console's tables (design.md §13.3): agent sessions and the documents waiting for a reader,
// a page at a time from the server, and every source with how it fares. Each query is bounded and
// served by an index (§13.4).

const DAY_MS = 86_400_000;
export const MAX_PAGE = 100;

export const pageSchema = z.object({
  page: z.number().int().min(0).default(0),
  size: z.number().int().min(1).max(MAX_PAGE).default(50),
});
export type Page = z.infer<typeof pageSchema>;

// Sessions -----------------------------------------------------------------------------------------

export const sessionRowSchema = z.object({
  id: z.string(),
  agent: z.enum(agents),
  subject: refSchema,
  status: z.enum(sessionStatuses),
  outcome: z.string().nullable(),
  turns: z.number(),
  costUsd: z.number(),
  startedAt: z.number(),
  endedAt: z.number().nullable(),
  model: z.string().nullable(),
  // A failed session whose agent ran on the same subject again since, and finished.
  ranAgain: z.boolean().default(false),
});
export type SessionRow = z.infer<typeof sessionRowSchema>;

export const sessionFilterSchema = pageSchema.extend({
  agent: z.enum(agents).optional(),
  status: z.enum(sessionStatuses).optional(),
});
export type SessionFilter = z.input<typeof sessionFilterSchema>;

export const sessionPageSchema = z.object({
  rows: z.array(sessionRowSchema),
  total: z.number(),
});

/** Each session's model, from its turns (all of a session's turns use one model). */
const modelsOf = async (db: Database, ids: string[]) => {
  const parts = await Promise.all(
    chunked(ids).map((part) =>
      db
        .select({ id: agentTurn.sessionId, model: max(agentTurn.model) })
        .from(agentTurn)
        .where(inArray(agentTurn.sessionId, part))
        .groupBy(agentTurn.sessionId)
    )
  );
  return new Map(parts.flat().map((r) => [r.id, r.model]));
};

/** Finished sessions on the subjects of failed ones, to tell a failure that ran again since. */
const laterRuns = async (db: Database, failed: { subjectId: string }[]) => {
  const ids = [...new Set(failed.map((r) => r.subjectId))];
  const parts = await Promise.all(
    chunked(ids).map((part) =>
      db
        .select({
          agent: agentSession.agent,
          subjectId: agentSession.subjectId,
          startedAt: agentSession.startedAt,
        })
        .from(agentSession)
        .where(
          and(
            inArray(agentSession.subjectId, part),
            inArray(agentSession.status, ["done", "skipped"])
          )
        )
    )
  );
  return parts.flat();
};

/** Agent sessions, newest first, a page at a time. */
export const loadSessionRows = async (
  db: Database,
  filter: SessionFilter
): Promise<z.infer<typeof sessionPageSchema>> => {
  const { page, size, agent, status } = sessionFilterSchema.parse(filter);
  const where = and(
    agent ? eq(agentSession.agent, agent) : undefined,
    status ? eq(agentSession.status, status) : undefined
  );
  const [rows, [total]] = await Promise.all([
    db
      .select()
      .from(agentSession)
      .where(where)
      .orderBy(desc(agentSession.startedAt), desc(agentSession.id))
      .limit(size)
      .offset(page * size),
    db.select({ n: count() }).from(agentSession).where(where),
  ]);
  const models = await modelsOf(
    db,
    rows.map((r) => r.id)
  );
  const again = await laterRuns(
    db,
    rows.filter((r) => r.status === "failed")
  );
  const sessions = rows.map((r) => ({
    id: r.id,
    agent: r.agent,
    subject: ref(r.subjectKind, r.subjectId),
    status: r.status,
    outcome: r.outcome,
    turns: r.turns,
    costUsd: r.costUsd,
    startedAt: r.startedAt.getTime(),
    endedAt: r.endedAt?.getTime() ?? null,
    model: models.get(r.id) ?? null,
    ranAgain:
      r.status === "failed" &&
      again.some(
        (l) =>
          l.agent === r.agent &&
          l.subjectId === r.subjectId &&
          l.startedAt > r.startedAt
      ),
  }));
  await nameRefs(
    db,
    sessions.map((s) => s.subject)
  );
  return { rows: sessions, total: total?.n ?? 0 };
};

// Read now -----------------------------------------------------------------------------------------

export const queueRowSchema = z.object({
  id: z.string(),
  title: z.string().nullable(),
  url: z.string(),
  sourceId: z.string(),
  source: z.string(),
  bloc: z.string(),
  language: z.string().nullable(),
  publishedAt: z.number().nullable(),
  discoveredAt: z.number(),
  // Why the last read failed; such a document is read again under a fresh run (read-now.ts).
  failure: z.string().nullable(),
});
export type QueueRow = z.infer<typeof queueRowSchema>;

export const queueFilterSchema = pageSchema.extend({
  source: z.string().max(64).optional(),
  bloc: z.string().max(32).optional(),
  q: z.string().max(200).optional(),
});
export type QueueFilter = z.input<typeof queueFilterSchema>;

export const queuePageSchema = z.object({
  rows: z.array(queueRowSchema),
  total: z.number(),
  // Every source with documents waiting, for the filter, with how many.
  sources: z.array(
    z.object({
      id: z.string(),
      name: z.string(),
      bloc: z.string(),
      n: z.number(),
    })
  ),
});

const escapeLike = (text: string) => text.replaceAll(/[%_\\]/gu, "\\$&");

/** Captured documents no reader has taken up, or whose read failed, newest first, a page at a time. */
export const loadReadQueue = async (
  db: Database,
  filter: QueueFilter
): Promise<z.infer<typeof queuePageSchema>> => {
  const {
    page,
    size,
    source: sourceId,
    bloc,
    q,
  } = queueFilterSchema.parse(filter);
  const words = q?.trim();
  const waiting = inArray(document.status, ["fetched", "failed"]);
  const conditions: (SQL | undefined)[] = [
    waiting,
    sourceId ? eq(document.sourceId, sourceId) : undefined,
    bloc ? eq(source.bloc, bloc) : undefined,
    words
      ? sql`${document.title} like ${`%${escapeLike(words)}%`} escape '\\'`
      : undefined,
  ];
  const where = and(...conditions);
  const [rows, [total], waitingBySource] = await Promise.all([
    db
      .select({
        id: document.id,
        title: document.title,
        url: document.url,
        sourceId: document.sourceId,
        source: source.name,
        bloc: source.bloc,
        language: document.language,
        publishedAt: document.publishedAt,
        discoveredAt: document.discoveredAt,
        status: document.status,
        failureReason: document.failureReason,
      })
      .from(document)
      .innerJoin(source, eq(source.id, document.sourceId))
      .where(where)
      .orderBy(desc(document.discoveredAt), desc(document.id))
      .limit(size)
      .offset(page * size),
    db
      .select({ n: count() })
      .from(document)
      .innerJoin(source, eq(source.id, document.sourceId))
      .where(where),
    db
      .select({
        id: source.id,
        name: source.name,
        bloc: source.bloc,
        n: count(),
      })
      .from(document)
      .innerJoin(source, eq(source.id, document.sourceId))
      .where(waiting)
      .groupBy(source.id)
      .orderBy(source.name),
  ]);
  return {
    rows: rows.map(({ status, failureReason, ...r }) => ({
      ...r,
      publishedAt: r.publishedAt?.getTime() ?? null,
      discoveredAt: r.discoveredAt.getTime(),
      failure: status === "failed" ? (failureReason ?? "unknown") : null,
    })),
    total: total?.n ?? 0,
    sources: waitingBySource,
  };
};

// Sources ------------------------------------------------------------------------------------------

export const sourceTableRowSchema = z.object({
  id: z.string(),
  name: z.string(),
  bloc: z.string(),
  kind: z.string(),
  country: z.string(),
  active: z.boolean(),
  paused: z.boolean(),
  // Documents found since midnight UTC, in the last day and the last week, and what became of the
  // week's.
  foundToday: z.number(),
  found24: z.number(),
  found7: z.number(),
  read7: z.number(),
  turnedAway7: z.number(),
  filtered7: z.number(),
  failed7: z.number(),
  lastRun: z.number().nullable(),
  lastError: z.string().nullable(),
  // The source renders its pages in the browser (pipeline's registry), and whether the stage has
  // browser rendering on; null when the pipeline did not answer.
  needsBrowser: z.boolean().nullable(),
  browserOn: z.boolean().nullable(),
});
export type SourceTableRow = z.infer<typeof sourceTableRowSchema>;

const countWhen = (condition: SQL) =>
  sql<number>`sum(case when ${condition} then 1 else 0 end)`;

/** Every source with its last week, its last run and that run's error. */
/** What the pipeline knows of capture: which sources need the browser, and whether it is on. */
export const pipelineSourcesSchema = z.object({
  browserRendering: z.boolean(),
  needsBrowser: z.array(z.string()),
});
export type PipelineSources = z.infer<typeof pipelineSourcesSchema>;

/** Whether a source renders its pages and whether rendering is on; null without the pipeline. */
const browserState = (
  capture: PipelineSources | null,
  needed: Set<string>,
  id: string
) =>
  capture
    ? { needsBrowser: needed.has(id), browserOn: capture.browserRendering }
    : { needsBrowser: null, browserOn: null };

export const loadSourceTable = async (
  db: Database,
  capture: PipelineSources | null,
  now: number = Date.now()
): Promise<SourceTableRow[]> => {
  const weekAgo = new Date(now - 7 * DAY_MS);
  const dayAgo = new Date(now - DAY_MS);
  const midnight = Math.floor(now / DAY_MS) * DAY_MS;
  const browserNeeded = new Set(capture?.needsBrowser);
  const [rows, week, runs] = await Promise.all([
    db.select().from(source).orderBy(source.name),
    db
      .select({
        id: document.sourceId,
        foundToday: countWhen(sql`${document.discoveredAt} >= ${midnight}`),
        found24: countWhen(
          sql`${document.discoveredAt} >= ${dayAgo.getTime()}`
        ),
        found7: count(),
        read7: countWhen(sql`${document.status} = 'processed'`),
        turnedAway7: countWhen(
          sql`${document.status} = 'skipped' and ${document.processedAt} is not null`
        ),
        filtered7: countWhen(
          sql`${document.status} = 'skipped' and ${document.processedAt} is null`
        ),
        failed7: countWhen(
          sql`${document.status} in ('failed', 'scrape_failed')`
        ),
      })
      .from(document)
      .where(gte(document.discoveredAt, weekAgo))
      .groupBy(document.sourceId),
    // Each source's last run and its error in one pass: with max(), SQLite takes the other columns
    // from the row holding the maximum. A subquery per run held production's database for 25
    // seconds (21 Oct).
    db
      .select({
        id: ingestRun.sourceId,
        last: max(ingestRun.finishedAt),
        error: ingestRun.error,
      })
      .from(ingestRun)
      .groupBy(ingestRun.sourceId),
  ]);
  const weekBy = new Map(week.map((w) => [w.id, w]));
  const runBy = new Map(runs.map((r) => [r.id, r]));
  return rows.map((s) => {
    const w = weekBy.get(s.id);
    const run = runBy.get(s.id);
    return {
      id: s.id,
      name: s.name,
      bloc: s.bloc,
      kind: s.kind,
      country: s.country,
      active: s.active,
      paused: s.paused,
      foundToday: Number(w?.foundToday ?? 0),
      found24: Number(w?.found24 ?? 0),
      found7: w?.found7 ?? 0,
      read7: Number(w?.read7 ?? 0),
      turnedAway7: Number(w?.turnedAway7 ?? 0),
      filtered7: Number(w?.filtered7 ?? 0),
      failed7: Number(w?.failed7 ?? 0),
      lastRun: run?.last?.getTime() ?? null,
      lastError: run?.error ?? null,
      ...browserState(capture, browserNeeded, s.id),
    };
  });
};
