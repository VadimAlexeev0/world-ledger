import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, createFileRoute } from "@tanstack/react-router";
import { Button } from "@world-ledger/ui/components/button";
import { Skeleton } from "@world-ledger/ui/components/skeleton";
import { cn } from "@world-ledger/ui/lib/utils";
import { LayersIcon, PlayIcon, PowerIcon } from "lucide-react";
import { toast } from "sonner";

import AdminTitle from "@/components/admin-title";
import EmptyState from "@/components/empty-state";
import { Figure, Section } from "@/components/page";
import StatusMark, { statusTone } from "@/components/status-mark";
import type { PipelineStatus } from "@/lib/api-types";
import { formatBytes, formatCount, formatUsd } from "@/lib/format";
import { documentStatusOrder } from "@/lib/labels";
import { orpc } from "@/utils/orpc";

// Past this, cold data moves to a per-year archive database (§7.2).
const ARCHIVE_BYTES = 6e9;

const backlogPrompt = (waiting: number) =>
  `Triage and extract ${formatCount(waiting)} captured documents through the Message Batches API, at half the price? Batches end within a day; the extracted documents are then placed live, oldest first, within the daily budget.`;

const livePrompt = (expiring: number) =>
  expiring > 0
    ? `${formatCount(expiring)} captured documents are older than a day and will expire unprocessed. Turn live processing on?`
    : "Turn live processing on? The pipeline will process what it captures, within the daily budget.";

// The owner's switch for unattended spend, and the backlog captured while it was off (§6.9).
const ProcessingSection = ({ status }: { status: PipelineStatus }) => {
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
  const { live, key, backlog: counts } = status;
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
      description={
        key
          ? "Off, nothing is processed unattended: captured documents wait for the backlog or for live processing. On, captured documents older than a day expire unprocessed."
          : "No model key is configured, so nothing can be processed."
      }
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
      <dl className="grid grid-cols-2 gap-y-6 sm:grid-cols-5">
        <Figure
          label="Live processing"
          value={live ? "On" : "Off"}
          tone={live ? undefined : "alert"}
        />
        <Figure label="Captured, waiting" value={formatCount(counts.waiting)} />
        <Figure
          label="Older than a day"
          value={formatCount(counts.expiring)}
          tone={counts.expiring > 0 && !live ? "alert" : undefined}
        />
        <Figure label="In a batch" value={formatCount(counts.batching)} />
        <Figure label="Extracted, to place" value={formatCount(counts.ready)} />
      </dl>
    </Section>
  );
};

const OverviewPage = () => {
  const queryClient = useQueryClient();
  const overview = useQuery(orpc.admin.overview.queryOptions());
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
    return <EmptyState title="Overview unavailable" />;
  }

  const {
    documents,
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
          label={processing.key ? "Live processing" : "Processing · no key"}
          value={processing.live ? "On" : "Off"}
          tone={processing.live ? undefined : "alert"}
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
                  <li
                    key={status}
                    className="flex items-baseline justify-between py-1.5"
                  >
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
                  </li>
                ))}
              </ul>
            </>
          )}
        </Section>
        <Section title="Model spend 24h">
          <dl className="grid grid-cols-2 gap-6">
            <Figure label="Spend" value={formatUsd(spend.usd)} />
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
