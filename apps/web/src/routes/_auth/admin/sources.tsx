import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, createFileRoute } from "@tanstack/react-router";
import { Input } from "@world-ledger/ui/components/input";
import { NativeSelect } from "@world-ledger/ui/components/native-select";
import { Switch } from "@world-ledger/ui/components/switch";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@world-ledger/ui/components/table";
import { cn } from "@world-ledger/ui/lib/utils";
import { ArrowDownIcon, ArrowUpIcon } from "lucide-react";
import { useId, useState } from "react";
import type { ReactNode } from "react";
import { toast } from "sonner";
import { z } from "zod";

import AdminTitle from "@/components/admin-title";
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
  "found",
  "captured",
  "scrapeFailed",
  "processed",
  "events",
  "claims",
] as const;
type SortKey = (typeof sortKeys)[number];

const searchSchema = z.object({
  period: z.enum(["day", "week"]).optional(),
  sort: z.enum(sortKeys).optional(),
  bloc: z.string().optional(),
});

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

const compare =
  (key: SortKey, period: Period) => (a: SourceStatRow, b: SourceStatRow) =>
    key === "name"
      ? a.name.localeCompare(b.name)
      : b[period][key] - a[period][key] || a.name.localeCompare(b.name);

const Num = ({
  value,
  tone,
  title,
}: {
  value: number;
  tone?: "alert" | "muted";
  title?: string;
}) => (
  <TableCell
    title={title}
    className={cn(
      "text-right font-mono tabular-nums",
      value === 0 && "text-muted-foreground/50",
      value > 0 && tone === "alert" && "text-trust-doubtful",
      value > 0 && tone === "muted" && "text-muted-foreground"
    )}
  >
    {formatCount(value)}
  </TableCell>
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

const SortHead = ({
  label,
  sortKey,
  active,
  onSort,
  className,
}: {
  label: string;
  sortKey: SortKey;
  active: SortKey;
  onSort: (key: SortKey) => void;
  className?: string;
}) => {
  const isActive = sortKey === active;
  const Icon = sortKey === "name" ? ArrowUpIcon : ArrowDownIcon;
  let ariaSort: "ascending" | "descending" | undefined;
  if (isActive) {
    ariaSort = sortKey === "name" ? "ascending" : "descending";
  }
  return (
    <TableHead aria-sort={ariaSort} className={className}>
      <button
        type="button"
        onClick={() => onSort(sortKey)}
        className={cn(
          // Buttons reset text-transform; the heading's small caps should carry through.
          "inline-flex items-center gap-0.5 [letter-spacing:inherit] [text-transform:inherit] hover:underline",
          isActive && "text-foreground"
        )}
      >
        {label}
        {isActive ? <Icon aria-hidden="true" className="size-3" /> : null}
      </button>
    </TableHead>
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

/** Spread: what each bloc brings in, and the events no other bloc has reported. */
const BlocTable = ({
  rows,
  stats,
  period,
  onBloc,
}: {
  rows: SourceStatRow[];
  stats: SourceStats;
  period: Period;
  onBloc: (bloc: string) => void;
}) => {
  const listed = rows.filter((s) => s.active);
  const captured = sum(listed, period, "captured");
  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead>Bloc</TableHead>
          <TableHead className="text-right">Sources</TableHead>
          <TableHead className="text-right">Captured</TableHead>
          <TableHead className="w-40">Share</TableHead>
          <TableHead className="text-right">Processed</TableHead>
          <TableHead className="text-right">Events</TableHead>
          <TableHead
            className="text-right"
            title="Events no outlet from another bloc has reported"
          >
            Only this bloc
          </TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {sortBlocs(listed.map((s) => s.bloc)).map((bloc) => {
          const members = listed.filter((s) => s.bloc === bloc);
          const blocCaptured = sum(members, period, "captured");
          const share = captured > 0 ? blocCaptured / captured : 0;
          const reach = stats.blocs[bloc]?.[period];
          return (
            <TableRow key={bloc}>
              <TableCell>
                <button
                  type="button"
                  onClick={() => onBloc(bloc)}
                  className="text-left font-medium hover:underline"
                >
                  {blocName(bloc)}
                </button>
              </TableCell>
              <TableCell className="text-right font-mono tabular-nums">
                {members.filter(isReading).length}/{members.length}
              </TableCell>
              <Num value={blocCaptured} />
              <TableCell>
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
              </TableCell>
              <Num value={sum(members, period, "processed")} />
              <Num value={reach?.events ?? 0} />
              <Num value={reach?.only ?? 0} tone="muted" />
            </TableRow>
          );
        })}
      </TableBody>
    </Table>
  );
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

const SourceRow = ({
  source,
  period,
  now,
  pending,
  onToggle,
}: {
  source: SourceStatRow;
  period: Period;
  now: number;
  pending: boolean;
  onToggle: (paused: boolean) => void;
}) => {
  const stats = source[period];
  const run = source.lastRun;
  const scrapeRate = stats.found > 0 ? stats.scrapeFailed / stats.found : 0;
  return (
    <TableRow className={cn(!isReading(source) && "text-muted-foreground")}>
      <TableCell>
        <Switch
          checked={isReading(source)}
          disabled={!source.active || pending}
          onCheckedChange={(checked) => onToggle(!checked)}
          aria-label={`Read ${source.name}`}
        />
      </TableCell>
      <TableCell>
        <SourceName source={source} attention={attentionOf(source, now)} />
      </TableCell>
      <TableCell className="whitespace-nowrap">
        {blocName(source.bloc)}
        <div className="text-muted-foreground font-mono text-[10px]">
          {source.originGroup} · {humanize(source.kind)}
        </div>
      </TableCell>
      <TableCell className="font-mono text-[11px] whitespace-nowrap">
        {run ? (
          <span title={run.finishedAt.toISOString()}>
            {formatRelative(run.finishedAt)}
            <div className="text-muted-foreground">
              {run.discovered}/{run.feedItems} new
            </div>
          </span>
        ) : (
          "–"
        )}
      </TableCell>
      <TableCell>
        <Sparkline values={source.daily} now={now} />
      </TableCell>
      <Num value={stats.found} />
      <Num value={stats.captured} />
      <Num value={stats.copies} tone="muted" />
      <Num
        value={stats.scrapeFailed}
        tone="alert"
        title={
          stats.found > 0
            ? `${formatPercent(scrapeRate)} of what it found`
            : undefined
        }
      />
      <Num value={stats.waiting} tone="muted" />
      <Num value={stats.processed} />
      <TableCell className="text-right font-mono tabular-nums">
        <span className={cn(stats.events === 0 && "text-muted-foreground/50")}>
          {formatCount(stats.events)}
        </span>
        {stats.onlyHere > 0 ? (
          <div
            className="text-muted-foreground text-[10px]"
            title="Events no other source has reported"
          >
            {formatCount(stats.onlyHere)} only here
          </div>
        ) : null}
      </TableCell>
      <Num value={stats.claims} />
    </TableRow>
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

const SourceTable = ({
  rows,
  period,
  sort,
  onSort,
  now,
}: {
  rows: SourceStatRow[];
  period: Period;
  sort: SortKey;
  onSort: (key: SortKey) => void;
  now: number;
}) => {
  const setPaused = useSetPaused();
  const head = (label: string, key: SortKey) => (
    <SortHead
      label={label}
      sortKey={key}
      active={sort}
      onSort={onSort}
      className="text-right"
    />
  );
  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead className="w-10">
            <span className="sr-only">Reading</span>
          </TableHead>
          <SortHead
            label="Source"
            sortKey="name"
            active={sort}
            onSort={onSort}
          />
          <TableHead>Bloc</TableHead>
          <TableHead>Last run</TableHead>
          <TableHead>7 days</TableHead>
          {head("Found", "found")}
          {head("Captured", "captured")}
          <TableHead className="text-right">Copies</TableHead>
          {head("Scrape ✕", "scrapeFailed")}
          <TableHead className="text-right">Waiting</TableHead>
          {head("Processed", "processed")}
          {head("Events", "events")}
          {head("Claims", "claims")}
        </TableRow>
      </TableHeader>
      <TableBody>
        {rows.map((s) => (
          <SourceRow
            key={s.id}
            source={s}
            period={period}
            now={now}
            pending={
              setPaused.isPending && setPaused.variables?.sourceId === s.id
            }
            onToggle={(paused) => setPaused.mutate({ sourceId: s.id, paused })}
          />
        ))}
        <TableRow className="border-rule border-t-2 font-medium">
          <TableCell />
          <TableCell colSpan={4}>
            {plural(rows.length, "source")} shown
          </TableCell>
          <Num value={sum(rows, period, "found")} />
          <Num value={sum(rows, period, "captured")} />
          <Num value={sum(rows, period, "copies")} tone="muted" />
          <Num value={sum(rows, period, "scrapeFailed")} tone="alert" />
          <Num value={sum(rows, period, "waiting")} tone="muted" />
          <Num value={sum(rows, period, "processed")} />
          <TableCell />
          <Num value={sum(rows, period, "claims")} />
        </TableRow>
      </TableBody>
    </Table>
  );
};

/** Every source: whether it is read, how its last run went, and what it brings in. */
const SourcesPage = () => {
  const id = useId();
  const search = Route.useSearch();
  const navigate = Route.useNavigate();
  const period = search.period ?? "day";
  const sort = search.sort ?? "captured";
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
    const needle = name.trim().toLowerCase();
    const shown = all
      .filter((s) => showRemoved || s.active)
      .filter((s) => !search.bloc || s.bloc === search.bloc)
      .filter((s) => !attentionOnly || attentionOf(s, now) !== null)
      .filter((s) => !needle || s.name.toLowerCase().includes(needle))
      .toSorted(compare(sort, period));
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
          <BlocTable
            rows={all}
            stats={stats}
            period={period}
            onBloc={(bloc) => setSearch({ bloc })}
          />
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
            rows={shown}
            period={period}
            sort={sort}
            onSort={(key) => setSearch({ sort: key })}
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
