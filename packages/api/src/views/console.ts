import type { Database } from "@world-ledger/db";
import { document, ingestRun, source } from "@world-ledger/db/schema/ingest";
import {
  agentSession,
  agentTurn,
  correction,
  marker,
} from "@world-ledger/db/schema/ledger";
import {
  isLiveProcessing,
  liveSince,
  readNowUntil,
} from "@world-ledger/db/settings";
import { isRenamed } from "@world-ledger/store/topic-names";
import { and, count, desc, eq, gte, max, ne, sql, sum } from "drizzle-orm";
import { z } from "zod";

import {
  appliedDiff,
  auditStatusSchema,
  diffSchema,
  loadAuditStatus,
  nameRefs,
  proposalOf,
  ref,
  refSchema,
  refsOf,
} from "./console-audit";
import type { Diff } from "./console-audit";

// The owner's console (UI milestone 7): the live-processing switch, what the models cost, the
// sources and how they fare, the corrections made, and what the agents flagged for a second look.
// Each section is one read; the console draws them as they are.

const DAY_MS = 86_400_000;
// How far back the cost table and source counts look.
export const CONSOLE_DAYS = 7;
const RECENT = 50;

export const liveSchema = z.object({
  on: z.boolean(),
  // When it was last turned on; null while it is off.
  since: z.number().nullable(),
});

export const costRowSchema = z.object({
  day: z.string(),
  agent: z.string(),
  model: z.string(),
  sessions: z.number(),
  turns: z.number(),
  costUsd: z.number(),
});

export const sourceRowSchema = z.object({
  id: z.string(),
  name: z.string(),
  bloc: z.string(),
  kind: z.string(),
  country: z.string(),
  active: z.boolean(),
  paused: z.boolean(),
  // Documents found in the console's window, and how many of them were read and filed.
  found: z.number(),
  processed: z.number(),
  lastRun: z.number().nullable(),
  lastError: z.string().nullable(),
});

export const correctionRowSchema = z.object({
  id: z.string(),
  subject: refSchema,
  action: z.string(),
  status: z.string(),
  author: z.string(),
  // The agent that made it ("auditor"), or null for the owner.
  agent: z.string().nullable(),
  reason: z.string().nullable(),
  // What an applied audit edit changed.
  diff: diffSchema.nullable(),
  // Undo reverses a record's standing correction: the newest applied one not yet undone.
  undoable: z.boolean(),
  undone: z.boolean(),
  at: z.number(),
});

/** An auditor's finding it would not apply itself, for the owner to read (approval comes later). */
export const proposalRowSchema = z.object({
  id: z.string(),
  subject: refSchema,
  check: z.string(),
  note: z.string(),
  diff: diffSchema.nullable(),
  at: z.number(),
});

export const markerRowSchema = z.object({
  id: z.string(),
  subject: refSchema,
  kind: z.string(),
  origin: z.string(),
  reason: z.string(),
  priority: z.number(),
  at: z.number(),
});

// A captured document no reader has taken up, which the owner may have read now.
export const waitingDocumentSchema = z.object({
  id: z.string(),
  title: z.string().nullable(),
  url: z.string(),
  source: z.string(),
  bloc: z.string(),
  publishedAt: z.number().nullable(),
  fetchedAt: z.number(),
});

export const readNowSchema = z.object({
  // Until when the editors follow the owner's last "Read now"; null when they no longer do.
  until: z.number().nullable(),
  // How many captured documents wait in the window shown, and the newest of them.
  waiting: z.number(),
  documents: z.array(waitingDocumentSchema),
});

export const consoleViewSchema = z.object({
  now: z.number(),
  live: liveSchema,
  readNow: readNowSchema,
  cost: z.array(costRowSchema),
  sources: z.array(sourceRowSchema),
  corrections: z.array(correctionRowSchema),
  proposals: z.array(proposalRowSchema),
  audit: auditStatusSchema,
  markers: z.array(markerRowSchema),
});
export type ConsoleView = z.infer<typeof consoleViewSchema>;

const loadLive = async (db: Database): Promise<z.infer<typeof liveSchema>> => {
  const since = await liveSince(db);
  return { on: await isLiveProcessing(db), since: since?.getTime() ?? null };
};

// How far back "Read now" offers documents, and how many it lists: today's news, newest first.
const READ_NOW_WINDOW_MS = DAY_MS;
const READ_NOW_LISTED = 40;

/** The newest captured documents waiting for a reader, for the owner's "Read now". */
const loadReadNow = async (
  db: Database,
  now: number
): Promise<z.infer<typeof readNowSchema>> => {
  const waiting = and(
    eq(document.status, "fetched"),
    gte(document.fetchedAt, new Date(now - READ_NOW_WINDOW_MS))
  );
  const [until, [total], rows] = await Promise.all([
    readNowUntil(db, new Date(now)),
    db.select({ n: count() }).from(document).where(waiting),
    db
      .select({
        id: document.id,
        title: document.title,
        url: document.url,
        source: source.name,
        bloc: source.bloc,
        publishedAt: document.publishedAt,
        fetchedAt: document.fetchedAt,
      })
      .from(document)
      .innerJoin(source, eq(source.id, document.sourceId))
      .where(waiting)
      .orderBy(desc(document.fetchedAt))
      .limit(READ_NOW_LISTED),
  ]);
  return {
    until,
    waiting: total?.n ?? 0,
    documents: rows.map((r) => ({
      ...r,
      publishedAt: r.publishedAt?.getTime() ?? null,
      fetchedAt: r.fetchedAt?.getTime() ?? now,
    })),
  };
};

/** Spend per UTC day, agent and model, newest day first. */
const loadCost = (db: Database, from: Date) =>
  db
    .select({
      day: sql<string>`strftime('%Y-%m-%d', ${agentTurn.createdAt} / 1000, 'unixepoch')`,
      agent: agentSession.agent,
      model: agentTurn.model,
      sessions: sql<number>`count(distinct ${agentTurn.sessionId})`,
      turns: count(),
      costUsd: sql<number>`coalesce(${sum(agentTurn.costUsd)}, 0)`,
    })
    .from(agentTurn)
    .innerJoin(agentSession, eq(agentSession.id, agentTurn.sessionId))
    .where(gte(agentTurn.createdAt, from))
    .groupBy(sql`1`, agentSession.agent, agentTurn.model)
    .orderBy(sql`1 desc`, desc(sql`6`));

const loadSources = async (db: Database, from: Date) => {
  const [rows, found, runs] = await Promise.all([
    db.select().from(source).orderBy(source.name),
    db
      .select({
        id: document.sourceId,
        found: count(),
        processed: sql<number>`sum(case when ${document.status} = 'processed' then 1 else 0 end)`,
      })
      .from(document)
      .where(gte(document.discoveredAt, from))
      .groupBy(document.sourceId),
    // Each source's last run and its error in one pass: with max(), SQLite takes the other columns
    // from the row holding the maximum. A subquery per run read 4.8 million rows for 19,000 runs on
    // production and held the database for 25 seconds, so every page waited (21 Oct).
    db
      .select({
        id: ingestRun.sourceId,
        last: max(ingestRun.finishedAt),
        error: ingestRun.error,
      })
      .from(ingestRun)
      .groupBy(ingestRun.sourceId),
  ]);
  const foundBy = new Map(found.map((f) => [f.id, f]));
  const lastBy = new Map(runs.map((r) => [r.id, r.last]));
  const errorBy = new Map(runs.map((r) => [r.id, r.error]));
  return rows.map((s) => ({
    id: s.id,
    name: s.name,
    bloc: s.bloc,
    kind: s.kind,
    country: s.country,
    active: s.active,
    paused: s.paused,
    found: foundBy.get(s.id)?.found ?? 0,
    processed: Number(foundBy.get(s.id)?.processed ?? 0),
    lastRun: lastBy.get(s.id)?.getTime() ?? null,
    lastError: errorBy.get(s.id) ?? null,
  }));
};

const undoesSchema = z.object({ undoes: z.string() });

/** Which rows stand (the one an undo would reverse, per record) and which were undone. */
const standingOf = (
  rows: {
    id: string;
    subjectKind: string;
    subjectId: string;
    action: string;
    status: string;
    payload: unknown;
  }[]
) => {
  const undone = new Set(
    rows.flatMap((r) => {
      const p = undoesSchema.safeParse(r.payload);
      return r.action === "undo" && p.success ? [p.data.undoes] : [];
    })
  );
  const standing = new Set<string>();
  const seen = new Set<string>();
  for (const r of rows) {
    const key = `${r.subjectKind}:${r.subjectId}`;
    const counts =
      r.status === "applied" && r.action !== "undo" && !undone.has(r.id);
    if (counts && !seen.has(key)) {
      seen.add(key);
      standing.add(r.id);
    }
  }
  return { standing, undone };
};

// An approved merge or move is final: no undo reverses it.
const FINAL = new Set(["merge", "move"]);

/** What an edit changed: an auditor's applied record or approved proposal, or a topic's names. */
const diffOf = (action: string, payload: unknown): Diff | null => {
  if (action === "rename") {
    return isRenamed(payload)
      ? {
          kind: "rename",
          before: payload.renamed.from,
          after: payload.renamed.to,
        }
      : null;
  }
  return action === "audit_edit" || action === "hide"
    ? (appliedDiff(payload) ?? proposalOf(payload)?.diff ?? null)
    : null;
};

const loadCorrections = async (db: Database) => {
  const rows = await db
    .select({ row: correction, agent: agentSession.agent })
    .from(correction)
    .leftJoin(agentSession, eq(agentSession.id, correction.author))
    .where(ne(correction.status, "proposed"))
    .orderBy(desc(correction.createdAt), desc(correction.id))
    .limit(RECENT);
  const { standing, undone } = standingOf(rows.map((r) => r.row));
  const corrections = rows.map(({ row: c, agent }) => {
    const diff = diffOf(c.action, c.payload);
    return {
      id: c.id,
      subject: ref(c.subjectKind, c.subjectId),
      action: c.action,
      status: c.status,
      author: c.author,
      agent,
      reason: c.reason,
      diff,
      undoable: standing.has(c.id) && !FINAL.has(diff?.kind ?? ""),
      undone: undone.has(c.id),
      at: c.createdAt.getTime(),
    };
  });
  await nameRefs(
    db,
    corrections.flatMap((c) => [c.subject, ...refsOf(c.diff)])
  );
  return corrections;
};

const loadProposals = async (db: Database) => {
  const rows = await db
    .select()
    .from(correction)
    .where(eq(correction.status, "proposed"))
    .orderBy(desc(correction.createdAt), desc(correction.id))
    .limit(RECENT);
  const proposals = rows.flatMap((c) => {
    const proposal = proposalOf(c.payload);
    return proposal
      ? [
          {
            id: c.id,
            subject: ref(c.subjectKind, c.subjectId),
            ...proposal,
            at: c.createdAt.getTime(),
          },
        ]
      : [];
  });
  await nameRefs(
    db,
    proposals.flatMap((p) => [p.subject, ...refsOf(p.diff)])
  );
  return proposals;
};

const loadMarkers = async (db: Database) => {
  const rows = await db
    .select()
    .from(marker)
    .where(eq(marker.status, "open"))
    .orderBy(marker.priority, desc(marker.createdAt))
    .limit(RECENT);
  const markers = rows.map((m) => ({
    id: m.id,
    subject: ref(m.subjectKind, m.subjectId),
    kind: m.kind,
    origin: m.origin,
    reason: m.reason,
    priority: m.priority,
    at: m.createdAt.getTime(),
  }));
  await nameRefs(
    db,
    markers.map((m) => m.subject)
  );
  return markers;
};

export const loadConsoleView = async (
  db: Database,
  now = Date.now()
): Promise<ConsoleView> => {
  const from = new Date(now - CONSOLE_DAYS * DAY_MS);
  const [live, readNow, cost, sources, corrections, proposals, audit, markers] =
    await Promise.all([
      loadLive(db),
      loadReadNow(db, now),
      loadCost(db, from),
      loadSources(db, from),
      loadCorrections(db),
      loadProposals(db),
      loadAuditStatus(db),
      loadMarkers(db),
    ]);
  return {
    now,
    live,
    readNow,
    cost,
    sources,
    corrections,
    proposals,
    audit,
    markers,
  };
};

/** Pauses a source's discovery, or resumes it; capture of what it already found goes on. */
export const setSourcePaused = (db: Database, id: string, paused: boolean) =>
  db.update(source).set({ paused }).where(eq(source.id, id));
