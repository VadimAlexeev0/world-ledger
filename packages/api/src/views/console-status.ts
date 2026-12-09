import type { Database } from "@world-ledger/db";
import { document, ingestRun } from "@world-ledger/db/schema/ingest";
import {
  agentSession,
  agentTurn,
  claim,
  correction,
  entity,
  event,
  relation,
  story,
} from "@world-ledger/db/schema/ledger";
import { promptRevision } from "@world-ledger/db/schema/prompts";
import {
  isLiveProcessing,
  liveSince,
  readNowUntil,
} from "@world-ledger/db/settings";
import { agents } from "@world-ledger/domain/vocabulary";
import { budgetToday } from "@world-ledger/store/budget";
import {
  and,
  count,
  countDistinct,
  eq,
  gte,
  isNull,
  max,
  sql,
  sum,
} from "drizzle-orm";
import { z } from "zod";

import { loadSessionRows, sessionRowSchema } from "./console-tables";

// The console's header and its Overview tab (design.md §13.2–13.3): the system's state at a glance,
// read every half minute while the console is open. Every query is bounded by time and served by an
// index (§13.4); the header's reads stay small however long the ledger runs.

const MINUTE_MS = 60_000;
const DAY_MS = 86_400_000;
// A capture run ends every five minutes; the last two cycles say whether sources are failing.
const RECENT_RUNS_MS = 10 * MINUTE_MS;
// The Overview's charts look back two weeks, its cost per document one.
export const OVERVIEW_DAYS = 14;
const COST_DAYS = 7;
const RECENT_SESSIONS = 8;

export const anthropicBalanceSchema = z.union([
  z.object({
    left: z.number(),
    topUps: z.number(),
    spent: z.number(),
    since: z.number(),
  }),
  z.object({ missing: z.enum(["key", "top-ups", "answer"]) }),
]);
export type AnthropicBalance = z.infer<typeof anthropicBalanceSchema>;

export const liveSchema = z.object({
  on: z.boolean(),
  // When it was last turned on; null while it is off.
  since: z.number().nullable(),
});

// Command Code's plan as the pipeline reads it (design.md §13.2).
export const planMetersSchema = z.object({
  credit: z.number(),
  windows: z.array(
    z.object({
      name: z.string(),
      used: z.number(),
      cap: z.number(),
      resetAt: z.number().nullable(),
    })
  ),
});
export type PlanMetersView = z.infer<typeof planMetersSchema>;

export const consoleStatusSchema = z.object({
  now: z.number(),
  live: liveSchema,
  // Until when editors follow the owner's Read now or Edit again; null when they do not.
  followUntil: z.number().nullable(),
  // Model spend today (UTC) against the daily cap; the cap is null when the pipeline did not answer.
  budget: z.object({ spent: z.number(), cap: z.number().nullable() }),
  // What is left at the model provider; null when unknown.
  credit: z.object({ left: z.number(), total: z.number() }).nullable(),
  // Anthropic's balance: the owner's top-ups less the cost its Admin API reports since, or what is
  // missing to know it; null when the pipeline did not answer.
  anthropic: anthropicBalanceSchema.nullable(),
  // Command Code's plan: credit left and its windows; null when unknown.
  commandCode: planMetersSchema.nullable(),
  capture: z.object({
    lastRun: z.number().nullable(),
    // Sources read in the last two capture cycles, and how many of them failed.
    checked: z.number(),
    failing: z.number(),
  }),
  // Captured documents no reader has taken up, and the auditor's proposals that wait.
  waiting: z.number(),
  proposals: z.number(),
  // Prompt revisions proposed and waiting for the owner, for the Learning tab.
  lessons: z.number(),
});
export type ConsoleStatus = z.infer<typeof consoleStatusSchema>;

/** What the pipeline says about the cap and the providers' balances. */
export interface PipelineStatus {
  cap: number;
  credit: { left: number; total: number } | null;
  anthropic: AnthropicBalance;
  commandCode: PlanMetersView | null;
}

const one = <T>(rows: T[]): T | undefined => rows[0];

/** The first row's count, or nothing. */
const countOf = (rows: { n: number }[]): number => one(rows)?.n ?? 0;

/** What is left at each model provider, unknown where the pipeline did not answer. */
const providersOf = (
  pipeline: PipelineStatus | null
): Pick<ConsoleStatus, "credit" | "anthropic" | "commandCode"> => {
  const credit = pipeline?.credit ?? null;
  return {
    credit: credit && { left: credit.left, total: credit.total },
    anthropic: pipeline?.anthropic ?? null,
    commandCode: pipeline?.commandCode ?? null,
  };
};

export const loadConsoleStatus = async (
  db: Database,
  pipeline: PipelineStatus | null,
  now: number = Date.now()
): Promise<ConsoleStatus> => {
  const recent = new Date(now - RECENT_RUNS_MS);
  const [
    on,
    since,
    followUntil,
    budget,
    last,
    runs,
    waiting,
    proposals,
    lessons,
  ] = await Promise.all([
    isLiveProcessing(db),
    liveSince(db),
    readNowUntil(db, new Date(now)),
    budgetToday(db, pipeline?.cap ?? Number.POSITIVE_INFINITY, new Date(now)),
    db.select({ at: max(ingestRun.finishedAt) }).from(ingestRun),
    db
      .select({
        checked: countDistinct(ingestRun.sourceId),
        failing: sql<number>`count(distinct case when ${ingestRun.error} is not null then ${ingestRun.sourceId} end)`,
      })
      .from(ingestRun)
      .where(gte(ingestRun.finishedAt, recent)),
    db
      .select({ n: count() })
      .from(document)
      .where(eq(document.status, "fetched")),
    db
      .select({ n: count() })
      .from(correction)
      .where(eq(correction.status, "proposed")),
    db
      .select({ n: count() })
      .from(promptRevision)
      .where(eq(promptRevision.status, "proposed")),
  ]);
  const run = one(runs);
  return {
    now,
    live: { on, since: since?.getTime() ?? null },
    followUntil,
    budget: { spent: budget.spent, cap: pipeline?.cap ?? null },
    ...providersOf(pipeline),
    capture: {
      lastRun: one(last)?.at?.getTime() ?? null,
      checked: run?.checked ?? 0,
      failing: Number(run?.failing ?? 0),
    },
    waiting: countOf(waiting),
    proposals: countOf(proposals),
    lessons: countOf(lessons),
  };
};

// What became of a captured document (design.md §13.3): read and filed, turned away by its reader,
// failed, filtered at capture (a first listing's baseline, a digest, a relay or a paywall), or
// still waiting for a reader.
export const captureOutcomes = [
  "read",
  "turned_away",
  "failed",
  "filtered",
  "waiting",
] as const;

const OUTCOME = sql<(typeof captureOutcomes)[number]>`case
  when ${document.status} = 'processed' then 'read'
  when ${document.status} = 'skipped' and ${document.processedAt} is not null then 'turned_away'
  when ${document.status} in ('failed', 'scrape_failed') then 'failed'
  when ${document.status} = 'skipped' then 'filtered'
  else 'waiting' end`;

const DAY_OF = (column: unknown) =>
  sql<string>`strftime('%Y-%m-%d', ${column} / 1000, 'unixepoch')`;

export const consoleOverviewSchema = z.object({
  now: z.number(),
  // The chart's days, oldest first, as UTC dates.
  days: z.array(z.string()),
  spend: z.array(
    z.object({ day: z.string(), agent: z.enum(agents), costUsd: z.number() })
  ),
  captures: z.array(
    z.object({
      day: z.string(),
      outcome: z.enum(captureOutcomes),
      n: z.number(),
    })
  ),
  // The last 24 hours.
  day: z.object({
    captured: z.number(),
    filtered: z.number(),
    read: z.number(),
    turnedAway: z.number(),
    failed: z.number(),
    // Readers that failed, and sessions of any agent that failed and have not run again since.
    failedReads: z.number(),
    unresolvedFailures: z.number(),
  }),
  // The last seven days: what the models cost and how many documents were read for it.
  week: z.object({ spent: z.number(), read: z.number() }),
  ledger: z.object({
    stories: z.number(),
    events: z.number(),
    claims: z.number(),
    entities: z.number(),
    relations: z.number(),
  }),
  recent: z.array(sessionRowSchema),
});
export type ConsoleOverview = z.infer<typeof consoleOverviewSchema>;

const byOutcome = (rows: { outcome: string; n: number }[], outcome: string) =>
  rows.find((r) => r.outcome === outcome)?.n ?? 0;

/** The UTC days of the last `n`, oldest first. */
const daysBack = (now: number, n: number): string[] =>
  Array.from({ length: n }, (_, i) =>
    new Date(now - (n - 1 - i) * DAY_MS).toISOString().slice(0, 10)
  );

export const loadConsoleOverview = async (
  db: Database,
  now: number = Date.now()
): Promise<ConsoleOverview> => {
  const days = daysBack(now, OVERVIEW_DAYS);
  const from = new Date(`${days[0]}T00:00:00Z`);
  const dayAgo = new Date(now - DAY_MS);
  const weekAgo = new Date(now - COST_DAYS * DAY_MS);
  const [
    spend,
    captures,
    captured,
    ended,
    failedSessions,
    weekSpend,
    weekRead,
    counts,
    recent,
  ] = await Promise.all([
    db
      .select({
        day: DAY_OF(agentTurn.createdAt),
        agent: agentSession.agent,
        costUsd: sql<number>`coalesce(${sum(agentTurn.costUsd)}, 0)`,
      })
      .from(agentTurn)
      .innerJoin(agentSession, eq(agentSession.id, agentTurn.sessionId))
      .where(gte(agentTurn.createdAt, from))
      .groupBy(sql`1`, agentSession.agent),
    db
      .select({
        day: DAY_OF(document.discoveredAt),
        outcome: OUTCOME,
        n: count(),
      })
      .from(document)
      .where(gte(document.discoveredAt, from))
      .groupBy(sql`1`, sql`2`),
    db
      .select({ outcome: OUTCOME, n: count() })
      .from(document)
      .where(gte(document.discoveredAt, dayAgo))
      .groupBy(sql`1`),
    db
      .select({ outcome: OUTCOME, n: count() })
      .from(document)
      .where(gte(document.processedAt, dayAgo))
      .groupBy(sql`1`),
    db
      .select({
        agent: agentSession.agent,
        n: count(),
        // A failure is resolved when the same agent ran on the same subject again and finished.
        // The outer table is named in full: drizzle writes a lone table's columns unqualified,
        // which inside the subquery would mean the inner table's.
        unresolved: sql<number>`sum(case when exists (
          select 1 from agent_session later
          where later.agent = agent_session.agent
            and later.subject_kind = agent_session.subject_kind
            and later.subject_id = agent_session.subject_id
            and later.started_at > agent_session.started_at
            and later.status in ('done', 'skipped')
        ) then 0 else 1 end)`,
      })
      .from(agentSession)
      .where(
        and(
          eq(agentSession.status, "failed"),
          gte(agentSession.startedAt, dayAgo)
        )
      )
      .groupBy(agentSession.agent),
    db
      .select({ usd: sql<number>`coalesce(${sum(agentTurn.costUsd)}, 0)` })
      .from(agentTurn)
      .where(gte(agentTurn.createdAt, weekAgo)),
    db
      .select({ n: count() })
      .from(document)
      .where(
        and(
          eq(document.status, "processed"),
          gte(document.processedAt, weekAgo)
        )
      ),
    Promise.all([
      db.select({ n: count() }).from(story).where(isNull(story.mergedInto)),
      db.select({ n: count() }).from(event).where(isNull(event.mergedInto)),
      db.select({ n: count() }).from(claim).where(isNull(claim.mergedInto)),
      db.select({ n: count() }).from(entity).where(isNull(entity.mergedInto)),
      db.select({ n: count() }).from(relation),
    ]),
    loadSessionRows(db, { page: 0, size: RECENT_SESSIONS }),
  ]);
  const [stories, events, claims, entities, relations] = counts.map(
    (rows) => one(rows)?.n ?? 0
  );
  return {
    now,
    days,
    spend: spend.map((r) => ({ ...r, costUsd: Number(r.costUsd) })),
    captures,
    day: {
      captured:
        captured.reduce((n, r) => n + r.n, 0) - byOutcome(captured, "filtered"),
      filtered: byOutcome(captured, "filtered"),
      read: byOutcome(ended, "read"),
      turnedAway: byOutcome(ended, "turned_away"),
      failed: byOutcome(captured, "failed"),
      failedReads: failedSessions.find((r) => r.agent === "reader")?.n ?? 0,
      unresolvedFailures: failedSessions.reduce(
        (n, r) => n + Number(r.unresolved ?? 0),
        0
      ),
    },
    week: {
      spent: Number(one(weekSpend)?.usd ?? 0),
      read: one(weekRead)?.n ?? 0,
    },
    ledger: {
      stories: stories ?? 0,
      events: events ?? 0,
      claims: claims ?? 0,
      entities: entities ?? 0,
      relations: relations ?? 0,
    },
    recent: recent.rows,
  };
};
