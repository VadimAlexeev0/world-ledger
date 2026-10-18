import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, createFileRoute } from "@tanstack/react-router";
import { Button } from "@world-ledger/ui/components/button";
import { Skeleton } from "@world-ledger/ui/components/skeleton";
import { cn } from "@world-ledger/ui/lib/utils";
import { PlayIcon } from "lucide-react";
import { toast } from "sonner";

import AdminTitle from "@/components/admin-title";
import EmptyState from "@/components/empty-state";
import { Figure, Section } from "@/components/page";
import StatusMark, { statusTone } from "@/components/status-mark";
import { formatBytes, formatCount, formatUsd } from "@/lib/format";
import { documentStatusOrder } from "@/lib/labels";
import { orpc } from "@/utils/orpc";

// Past this, cold data moves to a per-year archive database (§7.2).
const ARCHIVE_BYTES = 6e9;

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
          label={processing.key ? "Processing" : "Processing · no key"}
          value={processing.processing === "on" ? "On" : "Off"}
          tone={processing.processing === "on" ? undefined : "alert"}
        />
      </dl>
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
