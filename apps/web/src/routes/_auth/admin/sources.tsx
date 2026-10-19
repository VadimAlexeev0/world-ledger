import { useQuery } from "@tanstack/react-query";
import { Link, createFileRoute } from "@tanstack/react-router";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@world-ledger/ui/components/table";
import { cn } from "@world-ledger/ui/lib/utils";

import AdminTitle from "@/components/admin-title";
import EmptyState from "@/components/empty-state";
import { TableSkeleton } from "@/components/skeletons";
import type { DocumentStatus } from "@/lib/api-types";
import { formatCount, formatRelative, humanize } from "@/lib/format";
import { orpc } from "@/utils/orpc";

const COLUMNS: { status: DocumentStatus; label: string; bad?: boolean }[] = [
  { status: "processed", label: "Done" },
  { status: "skipped", label: "Skip" },
  { status: "processing", label: "Busy" },
  { status: "fetched", label: "Fetched" },
  { status: "discovered", label: "New" },
  { status: "scrape_failed", label: "Scrape ✕", bad: true },
  { status: "failed", label: "Failed", bad: true },
];

// Runs every few minutes; the counts keep up without a reload.
const REFRESH_MS = 60_000;

const SourcesPage = () => {
  const sources = useQuery(
    orpc.admin.sources.queryOptions({ refetchInterval: REFRESH_MS })
  );
  return (
    <>
      <AdminTitle title="Sources" />
      {sources.isPending ? <TableSkeleton /> : null}
      {sources.isError ? <EmptyState title="Sources unavailable" /> : null}
      {sources.data?.length === 0 ? <EmptyState title="No sources" /> : null}
      {sources.data && sources.data.length > 0 ? (
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Source</TableHead>
              <TableHead>Kind</TableHead>
              <TableHead>Origin</TableHead>
              <TableHead>Last run</TableHead>
              <TableHead className="text-right">Items</TableHead>
              {COLUMNS.map((c) => (
                <TableHead key={c.status} className="text-right">
                  {c.label}
                </TableHead>
              ))}
            </TableRow>
          </TableHeader>
          <TableBody>
            {sources.data.map((source) => {
              const run = source.lastRun;
              return (
                <TableRow
                  key={source.id}
                  className={cn(!source.active && "opacity-50")}
                >
                  <TableCell>
                    <Link
                      to="/admin/documents"
                      search={{ sourceId: source.id }}
                      className="font-medium hover:underline"
                    >
                      {source.name}
                    </Link>
                    <div className="text-muted-foreground font-mono text-[10px]">
                      {source.country} · {source.language} · {source.fetchMode}
                    </div>
                  </TableCell>
                  <TableCell className="whitespace-nowrap">
                    {humanize(source.kind)}
                  </TableCell>
                  <TableCell className="font-mono text-[11px] whitespace-nowrap">
                    {source.originGroup} / {source.bloc}
                  </TableCell>
                  <TableCell className="font-mono text-[11px]">
                    {run ? (
                      <>
                        <span className="whitespace-nowrap">
                          {formatRelative(run.finishedAt)}
                        </span>
                        {run.error ? (
                          <div
                            className="text-trust-doubtful max-w-56 truncate"
                            title={run.error}
                          >
                            {run.error}
                          </div>
                        ) : null}
                      </>
                    ) : (
                      "–"
                    )}
                  </TableCell>
                  <TableCell className="text-right font-mono tabular-nums">
                    {run ? `${run.discovered}/${run.feedItems}` : "–"}
                  </TableCell>
                  {COLUMNS.map((c) => {
                    const n = source.documents[c.status] ?? 0;
                    return (
                      <TableCell
                        key={c.status}
                        className={cn(
                          "text-right font-mono tabular-nums",
                          n === 0 && "text-muted-foreground/50",
                          c.bad && n > 0 && "text-trust-doubtful"
                        )}
                      >
                        {formatCount(n)}
                      </TableCell>
                    );
                  })}
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      ) : null}
    </>
  );
};

export const Route = createFileRoute("/_auth/admin/sources")({
  component: SourcesPage,
});
