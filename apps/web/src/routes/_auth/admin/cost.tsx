import { useQuery } from "@tanstack/react-query";
import { Link, createFileRoute } from "@tanstack/react-router";
import { useMemo } from "react";

import AdminTitle from "@/components/admin-title";
import {
  ChartFrame,
  ColumnChart,
  LineSeriesChart,
  RankingChart,
} from "@/components/charts";
import type { Series } from "@/components/charts";
import { DataTable, dataColumns, useDataTable } from "@/components/data-table";
import EmptyState, { ErrorState } from "@/components/empty-state";
import { CallTable } from "@/components/llm-calls";
import { Figure, Section } from "@/components/page";
import { TableSkeleton } from "@/components/skeletons";
import type { CostDay, CostReport } from "@/lib/api-types";
import {
  formatCompact,
  formatCount,
  formatDayKey,
  formatDuration,
  formatHourStamp,
  formatHourTick,
  formatPercent,
  formatUsd,
  formatUsdPrecise,
} from "@/lib/format";
import { orpc } from "@/utils/orpc";

// Rough chars per output token for JSON answers; the rest of the output tokens are thinking.
const CHARS_PER_TOKEN = 3.5;
const DAY_MS = 86_400_000;
const REFRESH_MS = 60_000;
// Stages past this many in a chart share one "other" ink.
const STAGE_SERIES = 7;

const thinkingShare = (outputTokens: number, outputChars: number) => {
  if (!(outputTokens && outputChars)) {
    return null;
  }
  return Math.max(0, 1 - outputChars / CHARS_PER_TOKEN / outputTokens);
};

/** The last `count` UTC days, oldest first, as the database names them. */
const lastDays = (count: number, now: number) =>
  Array.from({ length: count }, (_, i) =>
    new Date(now - (count - 1 - i) * DAY_MS).toISOString().slice(0, 10)
  );

const sumBy = <T,>(rows: T[], value: (row: T) => number) =>
  rows.reduce((total, row) => total + value(row), 0);

/** Stages by spend, so the biggest keep the same ink in every chart. */
const stageSeries = (daily: CostDay[]): Series[] => {
  const spend = new Map<string, number>();
  for (const row of daily) {
    spend.set(row.stage, (spend.get(row.stage) ?? 0) + (row.usd ?? 0));
  }
  const ranked = [...spend].toSorted((a, b) => b[1] - a[1]);
  const named = ranked
    .slice(0, STAGE_SERIES)
    .map(([stage]) => ({ key: stage, label: stage }));
  return ranked.length > STAGE_SERIES
    ? [...named, { key: "other", label: "other", color: "var(--series-8)" }]
    : named;
};

const seriesKey = (series: Series[], stage: string) =>
  series.some((s) => s.key === stage) ? stage : "other";

const useCostCharts = (report: CostReport, now: number) =>
  useMemo(() => {
    const { daily } = report;
    const stages = stageSeries(daily);
    const days = lastDays(report.days, now);
    const perDay = days.map((day) => {
      const rows = daily.filter((row) => row.day === day);
      const point: Record<string, string | number> = { day };
      for (const s of stages) {
        point[s.key] = 0;
      }
      for (const row of rows) {
        const key = seriesKey(stages, row.stage);
        point[key] = Number(point[key] ?? 0) + (row.usd ?? 0);
      }
      const calls = sumBy(rows, (r) => r.calls);
      const failed = sumBy(rows, (r) => r.failed ?? 0);
      const retried = sumBy(rows, (r) => r.retried ?? 0);
      const input = sumBy(rows, (r) => r.inputTokens ?? 0);
      const cacheRead = sumBy(rows, (r) => r.cacheReadTokens ?? 0);
      const cacheWrite = sumBy(rows, (r) => r.cacheWriteTokens ?? 0);
      const output = sumBy(rows, (r) => r.outputTokens ?? 0);
      return {
        spend: point,
        outcome: {
          day,
          ok: calls - failed - Math.max(0, retried - failed),
          retried: Math.max(0, retried - failed),
          failed,
        },
        tokens: { day, input, cacheRead, cacheWrite, output },
        cache: {
          day,
          share:
            input + cacheRead + cacheWrite > 0
              ? cacheRead / (input + cacheRead + cacheWrite)
              : null,
        },
      };
    });
    const ranking = stages
      .map((s) => ({
        stage: s.label,
        usd: sumBy(
          daily.filter((row) => seriesKey(stages, row.stage) === s.key),
          (row) => row.usd ?? 0
        ),
      }))
      .toSorted((a, b) => b.usd - a.usd);
    return {
      stages,
      spend: perDay.map((d) => d.spend),
      outcomes: perDay.map((d) => d.outcome),
      tokens: perDay.map((d) => d.tokens),
      cache: perDay.map((d) => d.cache),
      ranking,
    };
  }, [report, now]);

const outcomeSeries: Series[] = [
  { key: "ok", label: "Answered first time", color: "var(--series-7)" },
  { key: "retried", label: "Answered after a retry", color: "var(--series-2)" },
  { key: "failed", label: "Failed", color: "var(--trust-doubtful)" },
];

const tokenSeries: Series[] = [
  { key: "input", label: "Input, fresh" },
  { key: "cacheRead", label: "Input, from cache" },
  { key: "cacheWrite", label: "Input, written to cache" },
  { key: "output", label: "Output and thinking" },
];

const latencySeries: Series[] = [
  { key: "p50", label: "Median" },
  { key: "p95", label: "Slowest 5%", color: "var(--series-2)" },
];

const callsSeries: Series[] = [
  { key: "calls", label: "Calls", color: "var(--series-7)" },
  { key: "retried", label: "Retried", color: "var(--series-2)" },
  { key: "failed", label: "Failed", color: "var(--trust-doubtful)" },
];

const dayHelper = dataColumns<CostDay>();

const dayColumns = dayHelper.columns([
  dayHelper.accessor("day", {
    header: "Day",
    sortFn: "text",
    cell: ({ getValue }) => formatDayKey(getValue()),
    meta: { className: "whitespace-nowrap font-mono text-[11px]" },
  }),
  dayHelper.accessor("stage", {
    header: "Stage",
    sortFn: "text",
    meta: { className: "font-mono text-[11px]" },
  }),
  dayHelper.accessor("model", {
    header: "Model",
    sortFn: "text",
    cell: ({ row }) =>
      row.original.effort
        ? `${row.original.model} · ${row.original.effort}`
        : row.original.model,
    meta: { className: "text-muted-foreground font-mono text-[11px]" },
  }),
  dayHelper.accessor("calls", {
    header: "Calls",
    sortFn: "basic",
    cell: ({ getValue }) => formatCount(getValue()),
    meta: { numeric: true },
  }),
  dayHelper.accessor((row) => row.failed ?? 0, {
    id: "failed",
    header: "Failed",
    sortFn: "basic",
    cell: ({ getValue }) =>
      getValue() > 0 ? (
        <span className="text-trust-doubtful">{formatCount(getValue())}</span>
      ) : (
        <span className="text-muted-foreground/50">0</span>
      ),
    meta: { numeric: true },
  }),
  dayHelper.accessor((row) => row.retried ?? 0, {
    id: "retried",
    header: "Retried",
    sortFn: "basic",
    cell: ({ getValue }) => formatCount(getValue()),
    meta: { numeric: true, title: "Calls that needed more than one request" },
  }),
  dayHelper.accessor((row) => row.inputTokens ?? 0, {
    id: "in",
    header: "In",
    sortFn: "basic",
    cell: ({ getValue }) => formatCompact(getValue()),
    meta: { numeric: true, title: "Fresh input tokens" },
  }),
  dayHelper.accessor((row) => row.cacheReadTokens ?? 0, {
    id: "cacheRead",
    header: "Cache read",
    sortFn: "basic",
    cell: ({ getValue }) => formatCompact(getValue()),
    meta: { numeric: true },
  }),
  dayHelper.accessor((row) => row.outputTokens ?? 0, {
    id: "out",
    header: "Out",
    sortFn: "basic",
    cell: ({ getValue }) => formatCompact(getValue()),
    meta: { numeric: true, title: "Output tokens, thinking included" },
  }),
  dayHelper.accessor(
    (row) => thinkingShare(row.outputTokens ?? 0, row.outputChars ?? 0) ?? -1,
    {
      id: "thinking",
      header: "Thinking",
      sortFn: "basic",
      cell: ({ getValue }) =>
        getValue() < 0 ? "–" : formatPercent(getValue()),
      meta: {
        numeric: true,
        title: "Share of output tokens not in the visible answer",
      },
    }
  ),
  dayHelper.accessor((row) => row.latencyMs ?? 0, {
    id: "latency",
    header: "Latency",
    sortFn: "basic",
    cell: ({ getValue }) => formatDuration(getValue()),
    meta: { numeric: true, title: "Mean per call" },
  }),
  dayHelper.accessor((row) => row.usd ?? 0, {
    id: "usd",
    header: "Spend",
    sortFn: "basic",
    cell: ({ getValue }) => formatUsdPrecise(getValue()),
    meta: { numeric: true },
  }),
]);

const DayTable = ({ daily }: { daily: CostDay[] }) => {
  const table = useDataTable({
    columns: dayColumns,
    data: daily,
    getRowId: (row) => `${row.day}-${row.stage}-${row.model}-${row.effort}`,
    initialState: { sorting: [{ id: "day", desc: true }] },
  });
  return <DataTable table={table} />;
};

const CostCharts = ({ report, now }: { report: CostReport; now: number }) => {
  const charts = useCostCharts(report, now);
  const lastDay = report.hours.slice(-24);
  const quiet =
    sumBy(report.hours, (h) => h.calls) === 0
      ? "No model calls in the last 48 hours."
      : undefined;
  return (
    <>
      <ChartFrame
        title={`Spend per day, last ${report.days} days`}
        description="Each column is a day's spend, split by stage."
        series={charts.stages}
        className="mt-8"
      >
        <ColumnChart
          data={charts.spend}
          x="day"
          series={charts.stages}
          format={formatUsd}
          labelFormat={formatDayKey}
          xFormat={formatDayKey}
          height={240}
        />
      </ChartFrame>
      <div className="mt-10 grid gap-x-10 gap-y-10 lg:grid-cols-2">
        <ChartFrame
          title="Spend per hour, last 48 hours"
          description="Live processing shows as steady columns; a run you started, as a spike."
          empty={quiet}
        >
          <ColumnChart
            data={report.hours}
            x="hour"
            series={[{ key: "usd", label: "Spend", color: "var(--series-1)" }]}
            format={formatUsd}
            xFormat={formatHourTick}
            labelFormat={formatHourStamp}
          />
        </ChartFrame>
        <ChartFrame
          title="Calls per hour, last 48 hours"
          description="Retries are the model API pushing back: overloads and rate limits."
          series={callsSeries}
          empty={quiet}
        >
          <LineSeriesChart
            data={report.hours}
            x="hour"
            series={callsSeries}
            format={formatCount}
            xFormat={formatHourTick}
            labelFormat={formatHourStamp}
          />
        </ChartFrame>
        <ChartFrame
          title="How calls ended, per day"
          description="A failed call is one the client gave up on after its retries."
          series={outcomeSeries}
        >
          <ColumnChart
            data={charts.outcomes}
            x="day"
            series={outcomeSeries}
            format={formatCount}
            xFormat={formatDayKey}
          />
        </ChartFrame>
        <ChartFrame
          title="Tokens per day"
          description="Cache reads cost a tenth of fresh input; a falling cache share raises the bill."
          series={tokenSeries}
        >
          <ColumnChart
            data={charts.tokens}
            x="day"
            series={tokenSeries}
            format={formatCompact}
            xFormat={formatDayKey}
          />
        </ChartFrame>
        <ChartFrame
          title="Share of input read from cache, per day"
          description="The system prompt is cached; this is how much of the input it covered."
        >
          <LineSeriesChart
            data={charts.cache}
            x="day"
            series={[
              { key: "share", label: "From cache", color: "var(--series-3)" },
            ]}
            format={formatPercent}
            xFormat={formatDayKey}
          />
        </ChartFrame>
        <ChartFrame
          title="Latency by stage, last 24 hours"
          description={`Live calls only; ${formatCount(sumBy(report.latency, (s) => s.calls))} in the window.`}
          series={latencySeries}
          empty={
            report.latency.length === 0
              ? "No live calls in the last day."
              : undefined
          }
        >
          <RankingChart
            data={report.latency}
            label="stage"
            series={latencySeries}
            format={formatDuration}
          />
        </ChartFrame>
        <ChartFrame
          title={`Spend by stage, last ${report.days} days`}
          description={`${formatUsd(sumBy(charts.ranking, (s) => s.usd))} in all.`}
        >
          <RankingChart
            data={charts.ranking}
            label="stage"
            series={[{ key: "usd", label: "Spend", color: "var(--series-1)" }]}
            format={formatUsd}
          />
        </ChartFrame>
      </div>
      <p className="sr-only">
        The last day: {formatUsd(sumBy(lastDay, (h) => h.usd))} over{" "}
        {formatCount(sumBy(lastDay, (h) => h.calls))} calls.
      </p>
    </>
  );
};

const CostPage = () => {
  const cost = useQuery(
    orpc.admin.cost.queryOptions({ refetchInterval: REFRESH_MS })
  );
  if (cost.isPending) {
    return (
      <>
        <AdminTitle title="Cost" />
        <TableSkeleton />
      </>
    );
  }
  if (cost.isError) {
    return <ErrorState error={cost.error} name="Cost" />;
  }
  const report = cost.data;
  const now = cost.dataUpdatedAt;
  const lastDay = report.hours.slice(-24);
  const total = sumBy(report.daily, (row) => row.usd ?? 0);
  const failed = sumBy(lastDay, (h) => h.failed);
  const calls = sumBy(lastDay, (h) => h.calls);

  return (
    <>
      <AdminTitle title="Cost" />
      <dl className="grid grid-cols-2 gap-y-6 border-b pb-6 sm:grid-cols-3 lg:grid-cols-6">
        <Figure
          label="Spend 24h"
          value={formatUsd(sumBy(lastDay, (h) => h.usd))}
        />
        <Figure label={`Spend ${report.days} days`} value={formatUsd(total)} />
        <Figure
          label="Per document"
          value={
            report.perDocument
              ? formatUsdPrecise(report.perDocument.perDocument)
              : "–"
          }
        />
        <Figure label="Calls 24h" value={formatCount(calls)} />
        <Figure
          label="Retried 24h"
          value={formatCount(sumBy(lastDay, (h) => h.retried))}
        />
        <Figure
          label="Failed 24h"
          value={calls > 0 ? formatPercent(failed / calls) : "–"}
          tone={failed > 0 ? "alert" : undefined}
        />
      </dl>
      {report.daily.length === 0 ? (
        <EmptyState title="No model calls" />
      ) : (
        <>
          <CostCharts report={report} now={now} />
          <Section title="By day and stage">
            <DayTable daily={report.daily} />
          </Section>
        </>
      )}
      <Section
        title="Recent failures"
        actions={
          <Link
            to="/admin/calls"
            search={{ outcome: "failed" }}
            className="text-xs underline-offset-2 hover:underline"
          >
            Every failed call
          </Link>
        }
      >
        {report.recentFailures.length === 0 ? (
          <EmptyState title="No failures" />
        ) : (
          <CallTable calls={report.recentFailures} />
        )}
      </Section>
    </>
  );
};

export const Route = createFileRoute("/_auth/admin/cost")({
  component: CostPage,
});
