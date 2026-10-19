import type { Database } from "@world-ledger/db";
import {
  BASELINE_REASON,
  EXPIRED_REASON,
  TRIAGE_REASON_PREFIX,
} from "@world-ledger/db/reasons";
import { ingestRun, source } from "@world-ledger/db/schema/ingest";
import { and, eq, max, sql } from "drizzle-orm";

const DAY_MS = 86_400_000;
// The page compares the last day with the last week, and draws the week day by day.
export const SOURCE_STAT_DAYS = 7;

/** What a source brought in over a window, from discovery to the ledger. */
export interface SourceWindow {
  // New links; the first read's listing is the source's past and is left out.
  found: number;
  // Links not yet fetched.
  pending: number;
  // A body was kept for the ledger: everything but pending links, scrape failures and copies.
  captured: number;
  copies: number;
  scrapeFailed: number;
  // Captured and not yet through processing.
  waiting: number;
  processed: number;
  failed: number;
  rejected: number;
  expired: number;
  // Distinct events its documents reached, those no other source has reported, and claims it backs.
  events: number;
  onlyHere: number;
  claims: number;
}

export interface Reach {
  events: number;
  only: number;
}

const emptyWindow = (): SourceWindow => ({
  found: 0,
  pending: 0,
  captured: 0,
  copies: 0,
  scrapeFailed: 0,
  waiting: 0,
  processed: 0,
  failed: 0,
  rejected: 0,
  expired: 0,
  events: 0,
  onlyHere: 0,
  claims: 0,
});

interface DayRow {
  sourceId: string;
  day: number;
  found: number;
  pending: number;
  scrapeFailed: number;
  copies: number;
  waiting: number;
  processed: number;
  failed: number;
  rejected: number;
  expired: number;
  lastAt: number;
}

const COUNTED = [
  "found",
  "pending",
  "scrapeFailed",
  "copies",
  "waiting",
  "processed",
  "failed",
  "rejected",
  "expired",
] as const;

// Documents a source found over the week, by day since the week began; the last bucket is the last day.
const dailyCounts = (db: Database, week: number) => {
  const reason = sql`coalesce(d.failure_reason, '')`;
  const triage = sql`${reason} like ${`${TRIAGE_REASON_PREFIX}%`}`;
  const expired = sql`${reason} = ${EXPIRED_REASON}`;
  return db.all<DayRow>(sql`select d.source_id as sourceId,
      cast((d.discovered_at - ${week}) / ${DAY_MS} as integer) as day,
      count(*) as found,
      sum(d.status = 'discovered') as pending,
      sum(d.status = 'scrape_failed') as scrapeFailed,
      sum(d.status = 'skipped' and not ${triage} and not ${expired}) as copies,
      sum(d.status in ('fetched', 'queued', 'processing')) as waiting,
      sum(d.status = 'processed') as processed,
      sum(d.status = 'failed') as failed,
      sum(d.status = 'skipped' and ${triage}) as rejected,
      sum(d.status = 'skipped' and ${expired}) as expired,
      max(d.discovered_at) as lastAt
    from document d
    where d.discovered_at >= ${week} and ${reason} != ${BASELINE_REASON}
    group by 1, 2`);
};

interface ContributionRow {
  sourceId: string;
  eventsDay: number;
  eventsWeek: number;
  claimsDay: number;
  claimsWeek: number;
}

// Events reached and claims backed by the documents a source found in each window.
const contributions = (db: Database, week: number, day: number) =>
  db.all<ContributionRow>(sql`select sourceId,
      sum(eventsDay) as eventsDay, sum(eventsWeek) as eventsWeek,
      sum(claimsDay) as claimsDay, sum(claimsWeek) as claimsWeek
    from (
      select d.source_id as sourceId,
        count(distinct case when d.discovered_at >= ${day} then ed.event_id end) as eventsDay,
        count(distinct ed.event_id) as eventsWeek,
        0 as claimsDay, 0 as claimsWeek
      from event_document ed join document d on d.id = ed.document_id
      where d.discovered_at >= ${week}
      group by 1
      union all
      select a.source_id, 0, 0,
        count(distinct case when d.discovered_at >= ${day} then a.claim_id end),
        count(distinct a.claim_id)
      from assertion a join document d on d.id = a.document_id
      where d.discovered_at >= ${week}
      group by 1
    )
    group by sourceId`);

interface ReachRow {
  kind: "source" | "bloc" | "blocEvents" | "all";
  key: string;
  day: number;
  week: number;
}

// Over every event touched in the week, with all its reporting: the events only one source or one
// bloc has reported, the events each bloc reached, and how many events there were.
const reach = (db: Database, week: number, day: number) =>
  db.all<ReachRow>(sql`with touched as (
      select distinct ed.event_id from event_document ed
      join document d on d.id = ed.document_id
      where d.discovered_at >= ${week}
    ), reporting as (
      select ed.event_id, d.source_id, s.bloc, d.discovered_at
      from event_document ed
      join document d on d.id = ed.document_id
      join source s on s.id = d.source_id
      where ed.event_id in (select event_id from touched)
    ), per_event as (
      select event_id, count(distinct source_id) as sources, min(source_id) as source_id,
        count(distinct bloc) as blocs, min(bloc) as bloc, max(discovered_at) as last_at
      from reporting group by event_id
    )
    select 'source' as kind, source_id as key, sum(last_at >= ${day}) as day, count(*) as week
      from per_event where sources = 1 group by source_id
    union all
    select 'bloc', bloc, sum(last_at >= ${day}), count(*)
      from per_event where blocs = 1 group by bloc
    union all
    select 'blocEvents', bloc,
        count(distinct case when discovered_at >= ${day} then event_id end),
        count(distinct case when discovered_at >= ${week} then event_id end)
      from reporting group by bloc
    union all
    select 'all', '', coalesce(sum(last_at >= ${day}), 0), count(*) from per_event`);

// Each source's latest run; run IDs are random, so only the start time orders them.
const latestRuns = (db: Database) => {
  const latest = db
    .select({
      sourceId: ingestRun.sourceId,
      startedAt: max(ingestRun.startedAt).as("latest_started_at"),
    })
    .from(ingestRun)
    .groupBy(ingestRun.sourceId)
    .as("latest_run");
  return db
    .select({ run: ingestRun })
    .from(ingestRun)
    .innerJoin(
      latest,
      and(
        eq(latest.sourceId, ingestRun.sourceId),
        eq(latest.startedAt, ingestRun.startedAt)
      )
    );
};

/**
 * Every source with its last run and what it brought in over the last day and the last week.
 * Sources and their runs are the core's; documents and the ledger they fed are the version's.
 */
export const sourceStats = async (
  core: Database,
  db: Database,
  now = Date.now()
) => {
  const week = now - SOURCE_STAT_DAYS * DAY_MS;
  const day = now - DAY_MS;
  const [sources, runs, days, contributed, reached] = await Promise.all([
    core.select().from(source).orderBy(source.name),
    latestRuns(core),
    dailyCounts(db, week),
    contributions(db, week, day),
    reach(db, week, day),
  ]);

  const stats = new Map(
    sources.map((s) => [
      s.id,
      {
        day: emptyWindow(),
        week: emptyWindow(),
        daily: Array.from({ length: SOURCE_STAT_DAYS }, () => 0),
        lastFoundAt: null as number | null,
      },
    ])
  );
  for (const row of days) {
    const entry = stats.get(row.sourceId);
    if (!entry) {
      continue;
    }
    const totals =
      row.day >= SOURCE_STAT_DAYS - 1 ? [entry.day, entry.week] : [entry.week];
    for (const total of totals) {
      for (const key of COUNTED) {
        total[key] += row[key];
      }
    }
    const captured = row.found - row.pending - row.scrapeFailed - row.copies;
    const bucket = Math.min(Math.max(row.day, 0), SOURCE_STAT_DAYS - 1);
    entry.daily[bucket] = (entry.daily[bucket] ?? 0) + captured;
    entry.lastFoundAt = Math.max(entry.lastFoundAt ?? 0, row.lastAt);
  }
  for (const row of contributed) {
    const entry = stats.get(row.sourceId);
    if (entry) {
      entry.day.events = row.eventsDay;
      entry.week.events = row.eventsWeek;
      entry.day.claims = row.claimsDay;
      entry.week.claims = row.claimsWeek;
    }
  }
  const blocs: Record<string, { day: Reach; week: Reach }> = {};
  const blocEntry = (bloc: string) => {
    blocs[bloc] ??= {
      day: { events: 0, only: 0 },
      week: { events: 0, only: 0 },
    };
    return blocs[bloc];
  };
  const events = { day: 0, week: 0 };
  for (const row of reached) {
    if (row.kind === "source") {
      const entry = stats.get(row.key);
      if (entry) {
        entry.day.onlyHere = row.day;
        entry.week.onlyHere = row.week;
      }
    } else if (row.kind === "bloc") {
      const entry = blocEntry(row.key);
      entry.day.only = row.day;
      entry.week.only = row.week;
    } else if (row.kind === "blocEvents") {
      const entry = blocEntry(row.key);
      entry.day.events = row.day;
      entry.week.events = row.week;
    } else {
      events.day = row.day;
      events.week = row.week;
    }
  }

  return {
    sources: sources.map((s) => {
      const entry = stats.get(s.id);
      for (const total of entry ? [entry.day, entry.week] : []) {
        total.captured =
          total.found - total.pending - total.scrapeFailed - total.copies;
      }
      return {
        ...s,
        lastRun: runs.find((r) => r.run.sourceId === s.id)?.run ?? null,
        lastFoundAt: entry?.lastFoundAt ? new Date(entry.lastFoundAt) : null,
        day: entry?.day ?? emptyWindow(),
        week: entry?.week ?? emptyWindow(),
        daily: entry?.daily ?? [],
      };
    }),
    blocs,
    events,
  };
};
