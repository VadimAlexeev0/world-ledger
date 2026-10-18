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

import AdminTitle from "@/components/admin-title";
import EmptyState from "@/components/empty-state";
import Metrics from "@/components/metrics";
import { MetaLine, Section } from "@/components/page";
import { TableSkeleton } from "@/components/skeletons";
import { formatStamp, isRecord } from "@/lib/format";
import { evalStageNames } from "@/lib/labels";
import { orpc } from "@/utils/orpc";

const configChanges = (before: unknown, after: unknown) => {
  const a = isRecord(before) ? before : {};
  const b = isRecord(after) ? after : {};
  return [...new Set([...Object.keys(a), ...Object.keys(b)])]
    .filter((key) => a[key] !== b[key])
    .map((key) => ({
      key,
      before: String(a[key] ?? "–"),
      after: String(b[key] ?? "–"),
    }));
};

const RunPage = () => {
  const { runId } = Route.useParams();
  const runs = useQuery(orpc.admin.evals.runs.queryOptions());
  const results = useQuery(
    orpc.admin.evals.results.queryOptions({ input: { runId } })
  );
  const run = runs.data?.find((r) => r.id === runId);
  // Runs come newest first: the baseline is the last finished run of the same stage before this one.
  const baseline = run
    ? runs.data?.find(
        (r) =>
          r.stage === run.stage &&
          r.status === "done" &&
          r.createdAt < run.createdAt
      )
    : undefined;
  const changes =
    run && baseline ? configChanges(baseline.config, run.config) : [];

  return (
    <>
      <AdminTitle title={run ? `${evalStageNames[run.stage]} run` : "Run"} />
      {run ? (
        <div className="mb-4 space-y-2 border-b pb-4 font-mono text-[11px]">
          <MetaLine
            items={[
              run.status,
              `started ${formatStamp(run.createdAt)}`,
              run.finishedAt ? `finished ${formatStamp(run.finishedAt)}` : null,
              run.id,
            ]}
          />
          {run.error ? (
            <p className="text-trust-doubtful">{run.error}</p>
          ) : null}
          <Metrics metrics={run.metrics} baseline={baseline?.metrics} />
          {baseline ? (
            <div className="text-muted-foreground space-y-0.5">
              <p>
                against{" "}
                <Link
                  to="/admin/evals/runs/$runId"
                  params={{ runId: baseline.id }}
                  className="hover:text-foreground underline"
                >
                  {formatStamp(baseline.createdAt)}
                </Link>
                {changes.length === 0 ? " · same configuration" : null}
              </p>
              {changes.map((change) => (
                <p key={change.key}>
                  {change.key}: {change.before} → {change.after}
                </p>
              ))}
            </div>
          ) : null}
        </div>
      ) : null}
      <Section title="Per document" className="mt-0">
        {results.isPending ? <TableSkeleton /> : null}
        {results.isError ? <EmptyState title="Results unavailable" /> : null}
        {results.data?.length === 0 ? <EmptyState title="No results" /> : null}
        {results.data && results.data.length > 0 ? (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Document</TableHead>
                <TableHead>Metrics</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {results.data.map((r) => (
                <TableRow key={r.documentId}>
                  <TableCell className="max-w-md">
                    <Link
                      to="/admin/evals/label/$documentId"
                      params={{ documentId: r.documentId }}
                      className="font-display hover:underline"
                    >
                      {r.title ?? r.documentId}
                    </Link>
                  </TableCell>
                  <TableCell className="font-mono text-[11px]">
                    <Metrics metrics={r.metrics} />
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        ) : null}
      </Section>
    </>
  );
};

export const Route = createFileRoute("/_auth/admin/evals/runs/$runId")({
  component: RunPage,
});
