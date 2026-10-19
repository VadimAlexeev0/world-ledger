import { document, ingestRun } from "@world-ledger/db/schema/ingest";
import { llmCall } from "@world-ledger/db/schema/ledger";
import { and, desc, eq, gte, isNotNull, sql } from "drizzle-orm";
import type { AnySQLiteColumn } from "drizzle-orm/sqlite-core";

import { measureDocumentCost } from "../document-cost";
import { adminProcedure } from "../index";

const HOUR_MS = 3_600_000;
const DAY_MS = 86_400_000;
const COST_DAYS = 14;
const ACTIVITY_HOURS = 48;
const RECENT_FAILURES = 10;
const P50 = 0.5;
const P95 = 0.95;

const failed = sql<number>`sum(case when ${llmCall.error} is not null then 1 else 0 end)`;
// More than one HTTP request: the client retried an overload, a rate limit or a dropped answer.
const retried = sql<number>`sum(case when json_array_length(${llmCall.attempts}) > 1 then 1 else 0 end)`;

// D1 binds numbers as reals, so the division is cast back to whole hours.
const hourOf = (column: AnySQLiteColumn) =>
  sql<number>`cast(${column} / ${HOUR_MS} as integer) * ${HOUR_MS}`;

/** Every hour of the window, oldest first, so a quiet hour shows as zero rather than a gap. */
const hoursSince = (from: number, now: number) => {
  const first = Math.floor(from / HOUR_MS) * HOUR_MS;
  return Array.from(
    { length: Math.floor((now - first) / HOUR_MS) + 1 },
    (_, i) => first + i * HOUR_MS
  );
};

const quantile = (sorted: number[], q: number) =>
  sorted[Math.min(sorted.length - 1, Math.floor(q * sorted.length))] ?? 0;

const byHour = <T extends { hour: number }>(rows: T[]) =>
  new Map(rows.map((row) => [Number(row.hour), row]));

/** What OpenRouter reports of the configured key (the pipeline's `/internal/openrouter`). */
export type OpenRouterKey =
  | { configured: false }
  | { configured: true; ok: false; status: number; error: string | null }
  | {
      configured: true;
      ok: true;
      label: string | null;
      freeTier: boolean | null;
      creditLimit: number | null;
      creditRemaining: number | null;
      limitReset: string | null;
      usage: number | null;
      usageToday: number | null;
      freeModelRequests: {
        used: number;
        limit: number;
        remaining: number;
      } | null;
    };

export const activityRouter = {
  // Credit and free-model allowance of the OpenRouter key; null when the pipeline does not answer.
  openrouter: adminProcedure.handler(async ({ context: { pipeline } }) => {
    try {
      return (await pipeline("/internal/openrouter")) as OpenRouterKey;
    } catch {
      return null;
    }
  }),

  /**
   * Model spend for the Cost page: per day and stage (table and stacked columns), per hour over
   * two days, outcomes, and how long each stage's calls take.
   */
  cost: adminProcedure.handler(async ({ context: { db } }) => {
    const now = Date.now();
    const hourFrom = now - ACTIVITY_HOURS * HOUR_MS;
    const [daily, hourly, timings, recentFailures, perDocument] =
      await Promise.all([
        db
          .select({
            day: sql<string>`date(${llmCall.createdAt} / 1000, 'unixepoch')`,
            stage: llmCall.stage,
            model: llmCall.model,
            effort: llmCall.effort,
            calls: sql<number>`count(*)`,
            failed,
            retried,
            usd: sql<number>`sum(${llmCall.costUsd})`,
            inputTokens: sql<number>`sum(${llmCall.inputTokens})`,
            outputTokens: sql<number>`sum(${llmCall.outputTokens})`,
            cacheReadTokens: sql<number>`sum(${llmCall.cacheReadTokens})`,
            cacheWriteTokens: sql<number>`sum(${llmCall.cacheWriteTokens})`,
            outputChars: sql<number>`sum(${llmCall.outputChars})`,
            latencyMs: sql<number>`avg(${llmCall.latencyMs})`,
          })
          .from(llmCall)
          .where(gte(llmCall.createdAt, new Date(now - COST_DAYS * DAY_MS)))
          .groupBy(sql`1`, llmCall.stage, llmCall.model, llmCall.effort)
          .orderBy(desc(sql`1`)),
        db
          .select({
            hour: hourOf(llmCall.createdAt),
            usd: sql<number>`sum(${llmCall.costUsd})`,
            calls: sql<number>`count(*)`,
            failed,
            retried,
          })
          .from(llmCall)
          .where(gte(llmCall.createdAt, new Date(hourFrom)))
          .groupBy(sql`1`),
        // Live calls of the last day; a batch's latency is its wait, not the model's.
        db
          .select({ stage: llmCall.stage, ms: llmCall.latencyMs })
          .from(llmCall)
          .where(
            and(
              gte(llmCall.createdAt, new Date(now - DAY_MS)),
              eq(llmCall.batch, false)
            )
          ),
        db
          .select()
          .from(llmCall)
          .where(isNotNull(llmCall.error))
          .orderBy(desc(llmCall.id))
          .limit(RECENT_FAILURES),
        measureDocumentCost(db),
      ]);

    const spent = byHour(hourly);
    const hours = hoursSince(hourFrom, now).map((hour) => {
      const row = spent.get(hour);
      return {
        hour,
        usd: row?.usd ?? 0,
        calls: row?.calls ?? 0,
        failed: row?.failed ?? 0,
        retried: row?.retried ?? 0,
      };
    });

    const byStage = Map.groupBy(timings, (row) => row.stage);
    const latency = [...byStage].map(([stage, rows]) => {
      const sorted = rows.map((row) => row.ms).toSorted((a, b) => a - b);
      return {
        stage,
        calls: sorted.length,
        p50: quantile(sorted, P50),
        p95: quantile(sorted, P95),
      };
    });

    return {
      days: COST_DAYS,
      daily,
      hours,
      latency: latency.toSorted((a, b) => b.p95 - a.p95),
      recentFailures,
      perDocument,
    };
  }),

  /**
   * The last two days by the hour, for the Overview: what ingest found and captured, what was
   * processed, and what the model calls cost and how they went. Ingest's own health beside it.
   */
  activity: adminProcedure.handler(async ({ context: { core, db } }) => {
    const now = Date.now();
    const from = now - ACTIVITY_HOURS * HOUR_MS;
    // Every change to a document moves `updated_at`, so its index bounds each count.
    const touched = gte(document.updatedAt, new Date(from));
    const countBy = (column: AnySQLiteColumn) =>
      db
        .select({ hour: hourOf(column), n: sql<number>`count(*)` })
        .from(document)
        .where(and(touched, gte(column, new Date(from))))
        .groupBy(sql`1`);
    const [found, captured, processed, calls, [runs]] = await Promise.all([
      countBy(document.discoveredAt),
      countBy(document.fetchedAt),
      countBy(document.processedAt),
      db
        .select({
          hour: hourOf(llmCall.createdAt),
          usd: sql<number>`sum(${llmCall.costUsd})`,
          calls: sql<number>`count(*)`,
          failed,
          retried,
        })
        .from(llmCall)
        .where(gte(llmCall.createdAt, new Date(from)))
        .groupBy(sql`1`),
      core
        .select({
          lastAt: sql<number | null>`max(${ingestRun.finishedAt})`,
          // Runs in the last hour, and those that failed.
          hour: sql<number>`sum(case when ${ingestRun.startedAt} >= ${now - HOUR_MS} then 1 else 0 end)`,
          hourFailed: sql<number>`sum(case when ${ingestRun.startedAt} >= ${now - HOUR_MS} and ${ingestRun.error} is not null then 1 else 0 end)`,
        })
        .from(ingestRun),
    ]);

    const maps = {
      found: byHour(found),
      captured: byHour(captured),
      processed: byHour(processed),
      calls: byHour(calls),
    };
    const hours = hoursSince(from, now).map((hour) => {
      const call = maps.calls.get(hour);
      return {
        hour,
        found: maps.found.get(hour)?.n ?? 0,
        captured: maps.captured.get(hour)?.n ?? 0,
        processed: maps.processed.get(hour)?.n ?? 0,
        usd: call?.usd ?? 0,
        calls: call?.calls ?? 0,
        failed: call?.failed ?? 0,
        retried: call?.retried ?? 0,
      };
    });
    return {
      hours,
      ingest: {
        lastAt: runs?.lastAt ? new Date(runs.lastAt) : null,
        runsHour: runs?.hour ?? 0,
        failedHour: runs?.hourFailed ?? 0,
      },
    };
  }),
};
