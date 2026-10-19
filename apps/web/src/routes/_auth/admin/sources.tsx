import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, createFileRoute } from "@tanstack/react-router";
import type { SortingState, Updater } from "@tanstack/react-table";
import { functionalUpdate } from "@tanstack/react-table";
import { Input } from "@world-ledger/ui/components/input";
import { NativeSelect } from "@world-ledger/ui/components/native-select";
import { Switch } from "@world-ledger/ui/components/switch";
import { cn } from "@world-ledger/ui/lib/utils";
import { useId, useMemo, useState } from "react";
import type { ReactNode } from "react";
import { toast } from "sonner";
import { z } from "zod";

import AdminTitle from "@/components/admin-title";
import { DataTable, dataColumns, useDataTable } from "@/components/data-table";
import { ErrorState } from "@/components/empty-state";
import Field from "@/components/field";
import { Figure, Section } from "@/components/page";
import { TableSkeleton } from "@/components/skeletons";
import type { SourceStatRow, SourceStats, SourceWindow } from "@/lib/api-types";
import {
  formatCount,
  formatDate,
  formatPercent,
  formatRelative,
  humanize,
  plural,
} from "@/lib/format";
import { blocName, sortBlocs } from "@/lib/labels";
import { orpc } from "@/utils/orpc";

// Runs every few minutes; the counts keep up without a reload.
const REFRESH_MS = 60_000;
const DAY_MS = 86_400_000;
// A source that found nothing for two days, or fails to scrape a third of what it finds, needs a look.
const QUIET_MS = 2 * DAY_MS;
const SCRAPE_ALERT = 0.3;
const SCRAPE_ALERT_MIN = 5;

const periods = {
  day: "Last day",
  week: "Last 7 days",
} as const;
type Period = keyof typeof periods;
const isPeriod = (value: string): value is Period => value in periods;

const sortKeys = [
  "name",
  "bloc",
  "lastRun",
  "week",
  "found",
  "captured",
  "copies",
  "scrapeFailed",
  "waiting",
  "processed",
  "events",
  "claims",
] as const;
type SortKey = (typeof sortKeys)[number];

const searchSchema = z.object({
  period: z.enum(["day", "week"]).optional(),
  sort: z.enum(sortKeys).optional(),
  // Numbers sort high first, names A first; this flips it.
  flip: z.boolean().optional(),
  bloc: z.string().optional(),
});

const FIRST_UP: ReadonlySet<SortKey> = new Set(["name", "bloc"]);

const isReading = (s: SourceStatRow) => s.active && !s.paused;

/** Why a source being read needs a look, if it does. */
const attentionOf = (s: SourceStatRow, now: number): string | null => {
  if (!isReading(s)) {
    return null;
  }
  if (!s.lastRun) {
    return "Not read yet";
  }
  if (s.lastRun.error) {
    return `Last run failed: ${s.lastRun.error}`;
  }
  if (!s.lastFoundAt) {
    return "Nothing new in 7 days";
  }
  if (now - s.lastFoundAt.getTime() > QUIET_MS) {
    return `Nothing new since ${formatDate(s.lastFoundAt)}`;
  }
  const { found, scrapeFailed } = s.week;
  if (found >= SCRAPE_ALERT_MIN && scrapeFailed / found >= SCRAPE_ALERT) {
    return `${formatPercent(scrapeFailed / found)} of its items failed to scrape this week`;
  }
  return null;
};

const sum = (rows: SourceStatRow[], period: Period, key: keyof SourceWindow) =>
  rows.reduce((total, row) => total + row[period][key], 0);

/** A count, faded at zero; an alert count stands out once there is one. */
const Num = ({
  value,
  tone,
  title,
}: {
  value: number;
  tone?: "alert" | "muted";
  title?: string;
}) => (
  <span
    title={title}
    className={cn(
      value === 0 && "text-muted-foreground/50",
      value > 0 && tone === "alert" && "text-trust-doubtful",
      value > 0 && tone === "muted" && "text-muted-foreground"
    )}
  >
    {formatCount(value)}
  </span>
);

const dayLabel = (now: number, daysAgo: number) =>
  formatDate(new Date(now - daysAgo * DAY_MS));

/** Captured per day over the week, oldest first, scaled to the source's own busiest day. */
const Sparkline = ({ values, now }: { values: number[]; now: number }) => {
  const peak = Math.max(1, ...values);
  const days = values.map((value, i) => ({
    value,
    label: dayLabel(now, values.length - 1 - i),
  }));
  return (
    <div
      title={days.map((d) => `${d.label}: ${d.value}`).join("\n")}
      className="flex h-5 w-[3.75rem] items-end gap-px"
    >
      <span className="sr-only">
        Captured per day: {days.map((d) => `${d.label} ${d.value}`).join(", ")}
      </span>
      {days.map((d) => (
        <span
          key={d.label}
          aria-hidden="true"
          className={cn(
            "flex-1",
            d.value === 0 ? "bg-border h-px" : "bg-foreground/55"
          )}
          style={
            d.value === 0
              ? undefined
              : { height: `${Math.max(12, (d.value / peak) * 100)}%` }
          }
        />
      ))}
    </div>
  );
};

/** The headline numbers for the period, and what needs a look. */
const Summary = ({
  rows,
  stats,
  period,
  attention,
  onAttention,
}: {
  rows: SourceStatRow[];
  stats: SourceStats;
  period: Period;
  attention: number;
  onAttention: () => void;
}) => {
  const listed = rows.filter((s) => s.active);
  const reading = listed.filter(isReading).length;
  const paused = listed.length - reading;
  const found = sum(rows, period, "found");
  const scrapeFailed = sum(rows, period, "scrapeFailed");
  const scrapeRate = found > 0 ? scrapeFailed / found : 0;
  return (
    <section aria-label="Totals" className="mb-8">
      <dl className="grid grid-cols-2 gap-y-6 border-b pb-6 sm:grid-cols-3 lg:grid-cols-6">
        <Figure label="Reading" value={`${reading} of ${listed.length}`} />
        <Figure label="Found" value={formatCount(found)} />
        <Figure
          label="Captured"
          value={formatCount(sum(rows, period, "captured"))}
        />
        <Figure
          label="Scrape failures"
          value={formatPercent(scrapeRate)}
          tone={scrapeRate >= SCRAPE_ALERT ? "alert" : undefined}
        />
        <Figure
          label="Processed"
          value={formatCount(sum(rows, period, "processed"))}
        />
        <Figure
          label="Events reached"
          value={formatCount(stats.events[period])}
        />
      </dl>
      <p className="text-muted-foreground mt-3 text-xs">
        {plural(paused, "source")} paused ·{" "}
        {attention > 0 ? (
          <button
            type="button"
            onClick={onAttention}
            className="text-trust-doubtful underline-offset-2 hover:underline"
          >
            {plural(attention, "source")} need a look
          </button>
        ) : (
          "every source read is healthy"
        )}{" "}
        · {formatCount(sum(rows, period, "copies"))} copies skipped,{" "}
        {formatCount(sum(rows, period, "waiting"))} waiting to be processed
      </p>
    </section>
  );
};

interface BlocRow {
  id: string;
  name: string;
  reading: number;
  sources: number;
  captured: number;
  share: number;
  processed: number;
  events: number;
  only: number;
}

const blocRows = (
  rows: SourceStatRow[],
  stats: SourceStats,
  period: Period
): BlocRow[] => {
  const listed = rows.filter((s) => s.active);
  const captured = sum(listed, period, "captured");
  return sortBlocs(listed.map((s) => s.bloc)).map((bloc) => {
    const members = listed.filter((s) => s.bloc === bloc);
    const blocCaptured = sum(members, period, "captured");
    const reach = stats.blocs[bloc]?.[period];
    return {
      id: bloc,
      name: blocName(bloc),
      reading: members.filter(isReading).length,
      sources: members.length,
      captured: blocCaptured,
      share: captured > 0 ? blocCaptured / captured : 0,
      processed: sum(members, period, "processed"),
      events: reach?.events ?? 0,
      only: reach?.only ?? 0,
    };
  });
};

const ShareBar = ({ share }: { share: number }) => (
  <div className="flex items-center gap-2">
    <div className="bg-muted h-1.5 flex-1">
      <div
        className="bg-foreground/55 h-full"
        style={{ width: `${share * 100}%` }}
      />
    </div>
    <span className="text-muted-foreground w-9 text-right font-mono text-[11px] tabular-nums">
      {formatPercent(share)}
    </span>
  </div>
);

const blocHelper = dataColumns<BlocRow>();

/** Narrows the source table to one bloc. */
const BlocFilter = ({ bloc }: { bloc: BlocRow }) => {
  const navigate = Route.useNavigate();
  return (
    <button
      type="button"
      onClick={() =>
        navigate({
          search: (prev) => ({ ...prev, bloc: bloc.id }),
          replace: true,
        })
      }
      className="text-left font-medium hover:underline"
    >
      {bloc.name}
    </button>
  );
};

const blocColumns = blocHelper.columns([
  blocHelper.accessor("name", {
    header: "Bloc",
    sortFn: "text",
    cell: ({ row }) => <BlocFilter bloc={row.original} />,
  }),
  blocHelper.accessor("reading", {
    header: "Sources",
    sortFn: "basic",
    cell: ({ row }) => `${row.original.reading}/${row.original.sources}`,
    meta: { numeric: true, title: "Read of listed" },
  }),
  blocHelper.accessor("captured", {
    header: "Captured",
    sortFn: "basic",
    cell: ({ getValue }) => <Num value={getValue()} />,
    meta: { numeric: true },
  }),
  blocHelper.accessor("share", {
    header: "Share",
    sortFn: "basic",
    cell: ({ getValue }) => <ShareBar share={getValue()} />,
    meta: { headClassName: "w-40" },
  }),
  blocHelper.accessor("processed", {
    header: "Processed",
    sortFn: "basic",
    cell: ({ getValue }) => <Num value={getValue()} />,
    meta: { numeric: true },
  }),
  blocHelper.accessor("events", {
    header: "Events",
    sortFn: "basic",
    cell: ({ getValue }) => <Num value={getValue()} />,
    meta: { numeric: true },
  }),
  blocHelper.accessor("only", {
    header: "Only this bloc",
    sortFn: "basic",
    cell: ({ getValue }) => <Num value={getValue()} tone="muted" />,
    meta: {
      numeric: true,
      title: "Events no outlet from another bloc has reported",
    },
  }),
]);

/** Spread: what each bloc brings in, and the events no other bloc has reported. */
const BlocTable = ({
  stats,
  period,
}: {
  stats: SourceStats;
  period: Period;
}) => {
  const data = useMemo(
    () => blocRows(stats.sources, stats, period),
    [stats, period]
  );
  const table = useDataTable({
    columns: blocColumns,
    data,
    getRowId: (row) => row.id,
    initialState: { sorting: [{ id: "captured", desc: true }] },
  });
  return <DataTable table={table} />;
};

const SourceName = ({
  source,
  attention,
}: {
  source: SourceStatRow;
  attention: string | null;
}) => {
  let state: ReactNode = null;
  if (!source.active) {
    state = <span className="smallcaps text-[10px]">Removed</span>;
  } else if (source.paused) {
    state = <span className="smallcaps text-press text-[10px]">Paused</span>;
  }
  return (
    <>
      <div className="flex items-baseline gap-2">
        <Link
          to="/admin/documents"
          search={{ sourceId: source.id }}
          className="font-medium hover:underline"
        >
          {source.name}
        </Link>
        {state}
      </div>
      <div className="text-muted-foreground font-mono text-[10px]">
        {source.country} · {source.language} · {source.fetchMode}
      </div>
      {attention ? (
        <div
          className="text-trust-doubtful max-w-64 truncate text-[11px]"
          title={attention}
        >
          {attention}
        </div>
      ) : null}
    </>
  );
};

const useSetPaused = () => {
  const queryClient = useQueryClient();
  const queryKey = orpc.admin.sources.list.queryKey();
  return useMutation(
    orpc.admin.sources.setPaused.mutationOptions({
      // The switch moves at once; a failure puts it back.
      onMutate: ({ sourceId, paused }) => {
        queryClient.setQueryData<SourceStats>(queryKey, (data) =>
          data
            ? {
                ...data,
                sources: data.sources.map((s) =>
                  s.id === sourceId ? { ...s, paused } : s
                ),
              }
            : data
        );
      },
      onSuccess: ({ name, paused }) =>
        toast.success(
          paused
            ? `${name} paused: no new links are read until you resume it`
            : `${name} resumed: it is read on the next run`
        ),
      onError: (error) => toast.error(error.message),
      onSettled: () => queryClient.invalidateQueries({ queryKey }),
    })
  );
};

const Filters = ({
  rows,
  name,
  onName,
  bloc,
  onBloc,
  attentionOnly,
  onAttentionOnly,
  showRemoved,
  onShowRemoved,
}: {
  rows: SourceStatRow[];
  name: string;
  onName: (name: string) => void;
  bloc: string | undefined;
  onBloc: (bloc: string | undefined) => void;
  attentionOnly: boolean;
  onAttentionOnly: (on: boolean) => void;
  showRemoved: boolean;
  onShowRemoved: (on: boolean) => void;
}) => {
  const id = useId();
  const removed = rows.filter((s) => !s.active).length;
  return (
    <div className="mb-3 flex flex-wrap items-end gap-x-4 gap-y-3">
      <Field label="Name" htmlFor={`${id}-name`}>
        <Input
          id={`${id}-name`}
          value={name}
          onChange={(e) => onName(e.target.value)}
          placeholder="Filter sources"
          className="w-48"
        />
      </Field>
      <Field label="Bloc" htmlFor={`${id}-bloc`}>
        <NativeSelect
          id={`${id}-bloc`}
          value={bloc ?? ""}
          onChange={(e) => onBloc(e.target.value || undefined)}
          className="w-40"
        >
          <option value="">All blocs</option>
          {sortBlocs(rows.map((s) => s.bloc)).map((b) => (
            <option key={b} value={b}>
              {blocName(b)}
            </option>
          ))}
        </NativeSelect>
      </Field>
      <label className="flex h-8 items-center gap-2 text-xs">
        <input
          type="checkbox"
          checked={attentionOnly}
          onChange={(e) => onAttentionOnly(e.target.checked)}
          className="accent-foreground size-4"
        />
        Needs a look
      </label>
      {removed > 0 ? (
        <label className="flex h-8 items-center gap-2 text-xs">
          <input
            type="checkbox"
            checked={showRemoved}
            onChange={(e) => onShowRemoved(e.target.checked)}
            className="accent-foreground size-4"
          />
          Show removed ({removed})
        </label>
      ) : null}
    </div>
  );
};

/** The switch that stops or resumes reading a source, moving at once. */
const ReadSwitch = ({ source }: { source: SourceStatRow }) => {
  const setPaused = useSetPaused();
  return (
    <Switch
      checked={isReading(source)}
      disabled={!source.active || setPaused.isPending}
      onCheckedChange={(checked) =>
        setPaused.mutate({ sourceId: source.id, paused: !checked })
      }
      aria-label={`Read ${source.name}`}
    />
  );
};

const LastRun = ({ run }: { run: SourceStatRow["lastRun"] }) =>
  run ? (
    <span title={run.finishedAt.toISOString()}>
      {formatRelative(run.finishedAt)}
      <div className="text-muted-foreground">
        {run.discovered}/{run.feedItems} new
      </div>
    </span>
  ) : (
    "–"
  );

const sourceHelper = dataColumns<SourceStatRow>();

type CountKey = Exclude<keyof SourceWindow, "onlyHere">;

/** Sums the rows shown, for the footer. */
const shownTotal = (
  rows: { original: SourceStatRow }[],
  period: Period,
  key: CountKey
) =>
  sum(
    rows.map((row) => row.original),
    period,
    key
  );

const sourceColumns = (period: Period, now: number) => {
  const count = (
    key: CountKey,
    header: string,
    options: { tone?: "alert" | "muted"; title?: string } = {}
  ) =>
    sourceHelper.accessor((row) => row[period][key], {
      id: key,
      header,
      sortFn: "basic",
      cell: ({ row }) => {
        const stats = row.original[period];
        const scrape =
          key === "scrapeFailed" && stats.found > 0
            ? `${formatPercent(stats.scrapeFailed / stats.found)} of what it found`
            : undefined;
        return <Num value={stats[key]} tone={options.tone} title={scrape} />;
      },
      footer: ({ table }) => (
        <Num
          value={shownTotal(table.getRowModel().rows, period, key)}
          tone={options.tone}
        />
      ),
      meta: { numeric: true, title: options.title },
    });
  return sourceHelper.columns([
    sourceHelper.display({
      id: "read",
      header: () => <span className="sr-only">Reading</span>,
      cell: ({ row }) => <ReadSwitch source={row.original} />,
      meta: { className: "w-10" },
    }),
    sourceHelper.accessor("name", {
      header: "Source",
      sortFn: "text",
      cell: ({ row }) => (
        <SourceName
          source={row.original}
          attention={attentionOf(row.original, now)}
        />
      ),
      footer: ({ table }) =>
        `${plural(table.getRowModel().rows.length, "source")} shown`,
    }),
    sourceHelper.accessor((row) => blocName(row.bloc), {
      id: "bloc",
      header: "Bloc",
      sortFn: "text",
      cell: ({ row }) => (
        <>
          {blocName(row.original.bloc)}
          <div className="text-muted-foreground font-mono text-[10px]">
            {row.original.originGroup} · {humanize(row.original.kind)}
          </div>
        </>
      ),
      meta: { className: "whitespace-nowrap" },
    }),
    sourceHelper.accessor((row) => row.lastRun?.finishedAt.getTime() ?? 0, {
      id: "lastRun",
      header: "Last run",
      sortFn: "basic",
      cell: ({ row }) => <LastRun run={row.original.lastRun} />,
      meta: { className: "font-mono text-[11px] whitespace-nowrap" },
    }),
    sourceHelper.accessor((row) => row.daily.reduce((a, b) => a + b, 0), {
      id: "week",
      header: "7 days",
      sortFn: "basic",
      cell: ({ row }) => <Sparkline values={row.original.daily} now={now} />,
      meta: { title: "Captured per day; sorts by the week's total" },
    }),
    count("found", "Found"),
    count("captured", "Captured"),
    count("copies", "Copies", { tone: "muted" }),
    count("scrapeFailed", "Scrape ✕", {
      tone: "alert",
      title: "Found but failed to scrape",
    }),
    count("waiting", "Waiting", { tone: "muted" }),
    count("processed", "Processed"),
    sourceHelper.accessor((row) => row[period].events, {
      id: "events",
      header: "Events",
      sortFn: "basic",
      cell: ({ row }) => {
        const stats = row.original[period];
        return (
          <>
            <Num value={stats.events} />
            {stats.onlyHere > 0 ? (
              <div
                className="text-muted-foreground text-[10px]"
                title="Events no other source has reported"
              >
                {formatCount(stats.onlyHere)} only here
              </div>
            ) : null}
          </>
        );
      },
      meta: { numeric: true },
    }),
    count("claims", "Claims"),
  ]);
};

interface SourceFilters {
  name: string;
  bloc: string | undefined;
  attentionOnly: boolean;
  showRemoved: boolean;
}

const SourceTable = ({
  all,
  filters,
  period,
  sorting,
  onSorting,
  now,
}: {
  all: SourceStatRow[];
  filters: SourceFilters;
  period: Period;
  sorting: SortingState;
  onSorting: (updater: Updater<SortingState>) => void;
  now: number;
}) => {
  const { name, bloc, attentionOnly, showRemoved } = filters;
  const data = useMemo(() => {
    const needle = name.trim().toLowerCase();
    return all
      .filter((s) => showRemoved || s.active)
      .filter((s) => !bloc || s.bloc === bloc)
      .filter((s) => !attentionOnly || attentionOf(s, now) !== null)
      .filter((s) => !needle || s.name.toLowerCase().includes(needle));
  }, [all, name, bloc, attentionOnly, showRemoved, now]);
  const columns = useMemo(() => sourceColumns(period, now), [period, now]);
  const table = useDataTable({
    columns,
    data,
    getRowId: (row) => row.id,
    state: { sorting },
    onSortingChange: onSorting,
  });
  return (
    <DataTable
      table={table}
      footer
      rowClassName={(row) =>
        isReading(row.original) ? undefined : "text-muted-foreground"
      }
    />
  );
};

/** Every source: whether it is read, how its last run went, and what it brings in. */
const SourcesPage = () => {
  const id = useId();
  const search = Route.useSearch();
  const navigate = Route.useNavigate();
  const period = search.period ?? "day";
  const sort = search.sort ?? "captured";
  const { flip } = search;
  const sorting = useMemo<SortingState>(
    () => [{ id: sort, desc: FIRST_UP.has(sort) === Boolean(flip) }],
    [sort, flip]
  );
  const [name, setName] = useState("");
  const [attentionOnly, setAttentionOnly] = useState(false);
  const [showRemoved, setShowRemoved] = useState(false);
  const sources = useQuery(
    orpc.admin.sources.list.queryOptions({ refetchInterval: REFRESH_MS })
  );
  // Ages are measured from when the data was read, which also keeps rendering pure.
  const now = sources.dataUpdatedAt;

  const setSearch = (next: Partial<z.infer<typeof searchSchema>>) =>
    navigate({ search: (prev) => ({ ...prev, ...next }), replace: true });

  const content = () => {
    if (sources.isPending) {
      return <TableSkeleton />;
    }
    if (sources.isError) {
      return <ErrorState error={sources.error} name="Sources" />;
    }
    const stats = sources.data;
    const all = stats.sources;
    const needsLook = all.filter((s) => attentionOf(s, now) !== null);
    return (
      <>
        <Summary
          rows={all}
          stats={stats}
          period={period}
          attention={needsLook.length}
          onAttention={() => setAttentionOnly(true)}
        />
        <Section
          title="By bloc"
          description="What each camp brings in, and the events no other camp has reported."
          className="mt-0"
        >
          <BlocTable stats={stats} period={period} />
        </Section>
        <Section
          title="Sources"
          description="Switch a source off to stop reading it; what it already found is still processed."
        >
          <Filters
            rows={all}
            name={name}
            onName={setName}
            bloc={search.bloc}
            onBloc={(bloc) => setSearch({ bloc })}
            attentionOnly={attentionOnly}
            onAttentionOnly={setAttentionOnly}
            showRemoved={showRemoved}
            onShowRemoved={setShowRemoved}
          />
          <SourceTable
            all={all}
            filters={{
              name,
              bloc: search.bloc,
              attentionOnly,
              showRemoved,
            }}
            period={period}
            sorting={sorting}
            onSorting={(updater) => {
              const [next] = functionalUpdate(updater, sorting);
              const key = sortKeys.find((k) => k === next?.id);
              if (next && key) {
                setSearch({
                  sort: key,
                  flip: FIRST_UP.has(key) === next.desc ? true : undefined,
                });
              }
            }}
            now={now}
          />
        </Section>
      </>
    );
  };

  return (
    <>
      <AdminTitle
        title="Sources"
        actions={
          <Field label="Window" htmlFor={`${id}-period`}>
            <NativeSelect
              id={`${id}-period`}
              value={period}
              onChange={(e) => {
                if (isPeriod(e.target.value)) {
                  setSearch({ period: e.target.value });
                }
              }}
              className="w-36"
            >
              {Object.entries(periods).map(([key, label]) => (
                <option key={key} value={key}>
                  {label}
                </option>
              ))}
            </NativeSelect>
          </Field>
        }
      />
      {content()}
    </>
  );
};

export const Route = createFileRoute("/_auth/admin/sources")({
  validateSearch: searchSchema,
  component: SourcesPage,
});
