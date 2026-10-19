import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, createFileRoute } from "@tanstack/react-router";
import { Button } from "@world-ledger/ui/components/button";
import { Skeleton } from "@world-ledger/ui/components/skeleton";
import { cn } from "@world-ledger/ui/lib/utils";
import { LayersIcon, PlayIcon, PowerIcon } from "lucide-react";
import { toast } from "sonner";

import AdminTitle from "@/components/admin-title";
import EmptyState, { ErrorState } from "@/components/empty-state";
import { Figure, Section } from "@/components/page";
import StatusMark, { statusTone } from "@/components/status-mark";
import type { PipelineStatus, SkipKind } from "@/lib/api-types";
import { formatBytes, formatCount, formatUsd } from "@/lib/format";
import { documentStatusOrder } from "@/lib/labels";
import { orpc } from "@/utils/orpc";

// Past this, cold data moves to a per-year archive database (§7.2).
const ARCHIVE_BYTES = 6e9;
// Counts move while processing runs; the console follows them without a reload.
const REFRESH_MS = 30_000;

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
