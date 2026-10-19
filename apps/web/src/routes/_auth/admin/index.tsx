import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, createFileRoute } from "@tanstack/react-router";
import { Button } from "@world-ledger/ui/components/button";
import { Skeleton } from "@world-ledger/ui/components/skeleton";
import { cn } from "@world-ledger/ui/lib/utils";
import { LayersIcon, PlayIcon, PowerIcon } from "lucide-react";
import { toast } from "sonner";

import AdminTitle from "@/components/admin-title";
import { ChartFrame, ColumnChart, LineSeriesChart } from "@/components/charts";
import type { Series } from "@/components/charts";
import EmptyState, { ErrorState } from "@/components/empty-state";
import { Figure, Section } from "@/components/page";
import StatusMark, { statusTone } from "@/components/status-mark";
import type {
  Activity,
  OpenRouterKey,
  PipelineStatus,
  SkipKind,
} from "@/lib/api-types";
import {
  formatBytes,
  formatCount,
  formatHourStamp,
  formatHourTick,
  formatPercent,
  formatRelative,
  formatUsd,
} from "@/lib/format";
import { documentStatusOrder } from "@/lib/labels";
import { orpc } from "@/utils/orpc";

// Past this, cold data moves to a per-year archive database (§7.2).
const ARCHIVE_BYTES = 6e9;
// Counts move while processing runs; the console follows them without a reload.
const REFRESH_MS = 30_000;

// Ingest runs every five minutes; a gap of three runs means it has stopped.
const INGEST_STALE_MS = 15 * 60_000;
// The free-model allowance is low once this share of the day's requests is used.
const FREE_LOW = 0.8;

const documentSeries: Series[] = [
  { key: "found", label: "Found", color: "var(--series-8)" },
  { key: "captured", label: "Captured", color: "var(--series-1)" },
  { key: "processed", label: "Processed", color: "var(--series-3)" },
];

const sumHours = (
  hours: Activity["hours"],
  key:
    | "found"
    | "captured"
    | "processed"
    | "calls"
    | "failed"
    | "retried"
    | "usd"
) => hours.reduce((total, hour) => total + hour[key], 0);

const openRouterText = (key: OpenRouterKey | null | undefined) => {
  if (!key) {
    return { value: "–", note: "The pipeline did not answer", alert: false };
  }
  if (!key.configured) {
    return {
      value: "No key",
      note: "OPENROUTER_API_KEY is not set",
      alert: false,
    };
  }
  if (!key.ok) {
    return {
      value: "Refused",
      note: `OpenRouter answered ${key.status}${key.error ? `: ${key.error}` : ""}`,
      alert: true,
    };
  }
  const free = key.freeModelRequests;
  const credit =
    key.creditRemaining === null
      ? "no credit limit"
      : `${formatUsd(key.creditRemaining)} of ${formatUsd(key.creditLimit)} credit left`;
  return {
    value: free
      ? `${formatCount(free.used)}/${formatCount(free.limit)}`
      : formatUsd(key.usageToday),
    note: free
      ? `free-model requests today · ${credit}`
      : `spent today · ${credit}`,
    alert: free ? free.used >= free.limit * FREE_LOW : false,
  };
};

const Health = ({
  activity,
  openrouter,
  now,
}: {
  activity: Activity;
  openrouter: OpenRouterKey | null | undefined;
  now: number;
}) => {
  const lastHour = activity.hours.slice(-1);
  const { ingest } = activity;
  const stale =
    !ingest.lastAt || now - ingest.lastAt.getTime() > INGEST_STALE_MS;
  const calls = sumHours(lastHour, "calls");
  const failed = sumHours(lastHour, "failed");
  const router = openRouterText(openrouter);
  const items = [
    {
      label: "Ingest",
      value: ingest.lastAt ? formatRelative(ingest.lastAt, now) : "Never",
      note: `${formatCount(ingest.runsHour)} source reads this hour, ${formatCount(ingest.failedHour)} failed`,
      alert: stale,
      noteAlert: ingest.failedHour > 0,
    },
    {
      label: "Captured this hour",
      value: formatCount(sumHours(lastHour, "captured")),
      note: `${formatCount(sumHours(lastHour, "found"))} found`,
      alert: false,
    },
    {
      label: "Processed this hour",
      value: formatCount(sumHours(lastHour, "processed")),
      note: `${formatCount(sumHours(activity.hours.slice(-24), "processed"))} in 24 hours`,
      alert: false,
    },
    {
      label: "Model calls this hour",
      value: formatCount(calls),
      note:
        calls > 0
          ? `${formatPercent(failed / calls)} failed, ${formatCount(sumHours(lastHour, "retried"))} retried`
          : "none",
      alert: failed > 0,
    },
    { label: "OpenRouter", ...router },
  ];
  return (
    <dl className="grid grid-cols-2 gap-x-6 gap-y-5 sm:grid-cols-3 lg:grid-cols-5">
      {items.map((item) => (
        <div key={item.label} className="flex flex-col-reverse">
          <dt className="smallcaps text-muted-foreground mt-1">{item.label}</dt>
          <dd>
            <span
              className={cn(
                "font-display text-2xl font-semibold tabular-nums",
                item.alert && "text-press"
              )}
            >
              {item.value}
            </span>
            <span
              className={cn(
                "block text-xs",
                "noteAlert" in item && item.noteAlert
                  ? "text-trust-doubtful"
                  : "text-muted-foreground"
              )}
            >
              {item.note}
            </span>
          </dd>
        </div>
      ))}
    </dl>
  );
};

/** Is it working: ingest, capture, processing and the model APIs, then the last two days by the hour. */
const ActivitySection = () => {
  const activity = useQuery(
    orpc.admin.activity.queryOptions({ refetchInterval: REFRESH_MS })
  );
  const openrouter = useQuery(
    orpc.admin.openrouter.queryOptions({ refetchInterval: 5 * REFRESH_MS })
  );
  if (activity.isPending) {
    return <Skeleton className="mt-8 h-24" />;
  }
  if (activity.isError) {
    return <ErrorState error={activity.error} name="Activity" />;
  }
  const { hours } = activity.data;
  const spend = sumHours(hours, "usd");
  return (
    <Section
      title="Health"
      description="The last hour, and the last two days by the hour."
    >
      <Health
        activity={activity.data}
        openrouter={openrouter.data}
        now={activity.dataUpdatedAt}
      />
      <div className="mt-8 grid gap-x-10 gap-y-8 lg:grid-cols-2">
        <ChartFrame
          title="Documents per hour"
          description="Found by ingest, captured with a body, processed by the model."
          series={documentSeries}
        >
          <LineSeriesChart
            data={hours}
            x="hour"
            series={documentSeries}
            format={formatCount}
            xFormat={formatHourTick}
            labelFormat={formatHourStamp}
          />
        </ChartFrame>
        <ChartFrame
          title="Model spend per hour"
          description={`${formatUsd(spend)} over 48 hours.`}
          empty={
            spend === 0 ? "Nothing spent in the last 48 hours." : undefined
          }
        >
          <ColumnChart
            data={hours}
            x="hour"
            series={[{ key: "usd", label: "Spend", color: "var(--series-1)" }]}
            format={formatUsd}
            xFormat={formatHourTick}
            labelFormat={formatHourStamp}
          />
        </ChartFrame>
      </div>
    </Section>
  );
};

const skipKindNames: Record<SkipKind, string> = {
  baseline: "listed before the first read",
  copy: "copies",
  triage: "rejected by triage",
  expired: "expired unprocessed",
};

const backlogPrompt = (waiting: number) =>
  `Triage and extract ${formatCount(waiting)} captured documents through the Message Batches API, at half the price? Batches end within a day; the extracted documents are then placed live, oldest first, within the daily budget.`;

const livePrompt = (expiring: number) =>
  expiring > 0
    ? `${formatCount(expiring)} captured documents are older than a day and will expire unprocessed. Turn live processing on?`
    : "Turn live processing on? The pipeline will process what it captures, within the daily budget.";

const liveText = (status: PipelineStatus | null) => {
  if (!status) {
    return "Unknown";
  }
  return status.live ? "On" : "Off";
};

const budgetText = ({ limit, spent }: PipelineStatus["budget"]) =>
  limit === null
    ? formatUsd(spent)
    : `${formatUsd(spent)} of ${formatUsd(limit)}`;

const processingNote = ({ key, live, budget }: PipelineStatus) => {
  if (!key) {
    return "No model key is configured, so nothing can be processed.";
  }
  if (budget.limit !== null && budget.spent >= budget.limit) {
    return `The daily budget is spent: processing is paused until spend over the last 24 hours falls below ${formatUsd(budget.limit)}.`;
  }
  return live
    ? "Captured documents are processed as they arrive; any older than a day expire unprocessed."
    : "Nothing is processed unattended: captured documents wait for the backlog or for live processing. Turned on, captured documents older than a day expire unprocessed.";
};

// The owner's switch for unattended spend, and the backlog captured while it was off (§6.9).
const ProcessingSection = ({ status }: { status: PipelineStatus | null }) => {
  const queryClient = useQueryClient();
  const refresh = () =>
    queryClient.invalidateQueries({ queryKey: orpc.admin.key() });
  const setLive = useMutation(
    orpc.admin.setLive.mutationOptions({
      onSuccess: ({ live }) => {
        toast.success(
          live ? "Live processing is on" : "Live processing is off"
        );
        refresh();
      },
      onError: (error) => toast.error(error.message),
    })
  );
  const backlog = useMutation(
    orpc.admin.processBacklog.mutationOptions({
      onSuccess: ({ started, runs, reason }) => {
        if (reason) {
          toast.error(reason);
        }
        if (started > 0) {
          toast.success(
            `${formatCount(started)} documents sent in ${formatCount(runs)} batches`
          );
        }
        refresh();
      },
      onError: (error) => toast.error(error.message),
    })
  );
  if (!status) {
    return (
      <Section title="Processing">
        <EmptyState
          title="The pipeline did not answer"
          description="Live processing and backlog counts are unavailable; the rest of this page is current."
        />
      </Section>
    );
  }
  const { live, key, backlog: counts, budget } = status;
  const overBudget = budget.limit !== null && budget.spent >= budget.limit;
  const toggleLive = () => {
    // oxlint-disable-next-line no-alert -- spend confirmation
    if (live || window.confirm(livePrompt(counts.expiring))) {
      setLive.mutate({ on: !live });
    }
  };
  const startBacklog = () => {
    // oxlint-disable-next-line no-alert -- spend confirmation
    if (window.confirm(backlogPrompt(counts.waiting))) {
      backlog.mutate({});
    }
  };

  return (
    <Section
      title="Processing"
      description={processingNote(status)}
      actions={
        <div className="flex flex-wrap gap-2">
          <Button
            size="sm"
            variant="outline"
            onClick={startBacklog}
            disabled={!key || counts.waiting === 0 || backlog.isPending}
          >
            <LayersIcon aria-hidden="true" />
            {backlog.isPending ? "Sending" : "Process backlog via Batch API"}
          </Button>
          <Button
            size="sm"
            variant={live ? "outline" : "default"}
            onClick={toggleLive}
            disabled={!key || setLive.isPending}
            aria-pressed={live}
          >
            <PowerIcon aria-hidden="true" />
            {live ? "Turn live processing off" : "Turn live processing on"}
          </Button>
        </div>
      }
    >
      {/* Counts are of documents now, not over a window; live state is in the strip above. */}
      <dl className="grid grid-cols-2 gap-y-6 sm:grid-cols-5">
        <Figure
          label="Spend 24h"
          value={budgetText(budget)}
          tone={overBudget ? "alert" : undefined}
        />
        <Figure label="Captured, waiting" value={formatCount(counts.waiting)} />
        <Figure
          label="Of them older than a day"
          value={formatCount(counts.expiring)}
          tone={counts.expiring > 0 && !live ? "alert" : undefined}
        />
        <Figure
          label="In backlog · batching"
          value={formatCount(counts.batching)}
        />
        <Figure
          label="In backlog · to place"
          value={formatCount(counts.ready)}
        />
      </dl>
    </Section>
  );
};

const OverviewPage = () => {
  const queryClient = useQueryClient();
  const overview = useQuery(
    orpc.admin.overview.queryOptions({ refetchInterval: REFRESH_MS })
  );
  const ingest = useMutation(
    orpc.admin.ingest.mutationOptions({
      onSuccess: () => {
        toast.success("Ingest finished");
        queryClient.invalidateQueries({ queryKey: orpc.admin.key() });
      },
      onError: (error) => toast.error(error.message),
    })
  );

  const runButton = (
    <Button
      size="sm"
      onClick={() => ingest.mutate({})}
      disabled={ingest.isPending}
    >
      <PlayIcon aria-hidden="true" />
      {ingest.isPending ? "Ingesting" : "Run ingest"}
    </Button>
  );

  if (overview.isPending) {
    return (
      <>
        <AdminTitle title="Overview" actions={runButton} />
        <div className="grid grid-cols-2 gap-6 sm:grid-cols-4" aria-busy="true">
          {["a", "b", "c", "d"].map((k) => (
            <Skeleton key={k} className="h-16" />
          ))}
        </div>
      </>
    );
  }
  if (overview.isError) {
    return <ErrorState error={overview.error} name="Overview" />;
  }

  const {
    documents,
    skipped,
    ledger,
    openMarkers,
    spend,
    failures,
    databaseBytes,
    processing,
  } = overview.data;
  const totalDocs = documents.reduce((sum, d) => sum + d.n, 0);
  const counts = new Map(documents.map((d) => [d.status, d.n]));

  return (
    <>
      <AdminTitle title="Overview" actions={runButton} />
      <dl className="grid grid-cols-2 gap-y-6 border-b pb-6 sm:grid-cols-4 lg:grid-cols-8">
        <Figure label="Events" value={formatCount(ledger?.events)} />
        <Figure label="Claims" value={formatCount(ledger?.claims)} />
        <Figure label="Entities" value={formatCount(ledger?.entities)} />
        <Figure label="Theses" value={formatCount(ledger?.theses)} />
        <Figure label="Events 24h" value={formatCount(ledger?.eventsToday)} />
        <Figure
          label="Open markers"
          value={formatCount(openMarkers)}
          tone={openMarkers > 0 ? "alert" : undefined}
        />
        <Figure
          label="Database"
          value={formatBytes(databaseBytes)}
          tone={databaseBytes > ARCHIVE_BYTES ? "alert" : undefined}
        />
        {/* Off holds automatic intake; chosen documents and evals still run (§6.9). */}
        <Figure
          label={
            processing && !processing.key
              ? "Processing · no key"
              : "Live processing"
          }
          value={liveText(processing)}
          tone={processing?.live ? undefined : "alert"}
        />
      </dl>
      <ActivitySection />
      <ProcessingSection status={processing} />
      <div className="grid gap-x-10 lg:grid-cols-2">
        <Section title={`Documents 24h · ${formatCount(totalDocs)}`}>
          {totalDocs === 0 ? (
            <EmptyState title="No documents" />
          ) : (
            <>
              <div
                className="mb-3 flex h-3 w-full overflow-hidden border"
                aria-hidden="true"
              >
                {documentStatusOrder.map((status) => {
                  const n = counts.get(status) ?? 0;
                  return n > 0 ? (
                    <span
                      key={status}
                      style={{ width: `${(n / totalDocs) * 100}%` }}
                      className={cn("h-full bg-current", statusTone[status])}
                    />
                  ) : null;
                })}
              </div>
              <ul className="divide-y">
                {documentStatusOrder.map((status) => (
                  <li key={status} className="py-1.5">
                    <div className="flex items-baseline justify-between">
                      <Link
                        to="/admin/documents"
                        search={{ status }}
                        className="hover:underline"
                      >
                        <StatusMark status={status} />
                      </Link>
                      <span className="font-mono text-xs tabular-nums">
                        {formatCount(counts.get(status))}
                      </span>
                    </div>
                    {status === "skipped" && skipped.length > 0 ? (
                      <p className="text-muted-foreground mt-0.5 text-xs">
                        {skipped
                          .toSorted((a, b) => b.n - a.n)
                          .map(
                            (k) =>
                              `${formatCount(k.n)} ${skipKindNames[k.kind]}`
                          )
                          .join(" · ")}
                      </p>
                    ) : null}
                  </li>
                ))}
              </ul>
            </>
          )}
        </Section>
        <Section title="Model spend 24h">
          <dl className="grid grid-cols-2 gap-6">
            <Figure
              label="Spend"
              value={
                processing
                  ? budgetText({ ...processing.budget, spent: spend.usd })
                  : formatUsd(spend.usd)
              }
            />
            <Figure label="Calls" value={formatCount(spend.calls)} />
          </dl>
          <h3 className="smallcaps text-muted-foreground mt-6 mb-2 text-[10px]">
            Failures by stage
          </h3>
          {failures.length === 0 ? (
            <p className="font-display text-muted-foreground text-sm italic">
              None
            </p>
          ) : (
            <ul className="divide-y">
              {failures.map((f) => (
                <li
                  key={f.stage}
                  className="flex items-baseline justify-between py-1.5 text-xs"
                >
                  <span className="font-mono">{f.stage}</span>
                  <span className="text-trust-doubtful font-mono tabular-nums">
                    {formatCount(f.n)}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </Section>
      </div>
    </>
  );
};

export const Route = createFileRoute("/_auth/admin/")({
  component: OverviewPage,
});
