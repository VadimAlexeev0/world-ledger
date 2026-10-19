import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, createFileRoute } from "@tanstack/react-router";
import { Button } from "@world-ledger/ui/components/button";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@world-ledger/ui/components/table";
import { cn } from "@world-ledger/ui/lib/utils";
import { PlayIcon, SparklesIcon, Trash2Icon } from "lucide-react";
import { toast } from "sonner";

import AdminTitle from "@/components/admin-title";
import EmptyState from "@/components/empty-state";
import Metrics from "@/components/metrics";
import { Section } from "@/components/page";
import { ListSkeleton, TableSkeleton } from "@/components/skeletons";
import type { EvalStage, LabelStatus } from "@/lib/api-types";
import { formatStamp, humanize } from "@/lib/format";
import { evalStageNames, evalStageOrder } from "@/lib/labels";
import { orpc } from "@/utils/orpc";

const labelTone: Record<LabelStatus, string> = {
  draft: "text-trust-contested",
  corrected: "text-trust-corroborated",
  approved: "text-trust-confirmed",
};

const LabelState = ({ status }: { status: LabelStatus | null }) => (
  <span
    className={cn(
      "smallcaps text-[10px]",
      status ? labelTone[status] : "text-muted-foreground"
    )}
  >
    {status ?? "unlabelled"}
  </span>
);

const Bundles = () => {
  const queryClient = useQueryClient();
  const bundles = useQuery(orpc.admin.evals.bundles.queryOptions());
  const remove = useMutation(
    orpc.admin.evals.deleteBundle.mutationOptions({
      onSuccess: () =>
        queryClient.invalidateQueries({
          queryKey: orpc.admin.evals.bundles.key(),
        }),
      onError: (error) => toast.error(error.message),
    })
  );
  if (bundles.isPending) {
    return <ListSkeleton rows={3} />;
  }
  if (bundles.isError) {
    return <EmptyState title="Bundles unavailable" />;
  }
  if (bundles.data.length === 0) {
    return <EmptyState title="No bundles" />;
  }
  return (
    <ul className="grid gap-6 md:grid-cols-2">
      {bundles.data.map((bundle) => {
        const labelled = bundle.documents.filter(
          (d) => d.labelStatus === "corrected" || d.labelStatus === "approved"
        ).length;
        return (
          <li key={bundle.id} className="border-rule border-t-2 pt-2">
            <div className="flex items-start justify-between gap-2">
              <div>
                <h3 className="font-display text-base font-semibold">
                  {bundle.name}
                </h3>
                <p className="text-muted-foreground font-mono text-[10px]">
                  {humanize(bundle.kind)} · {labelled}/{bundle.documents.length}{" "}
                  labelled
                  {bundle.mirrorOf ? ` · mirrors ${bundle.mirrorOf}` : ""}
                </p>
              </div>
              <Button
                variant="ghost"
                size="icon-xs"
                aria-label={`Delete bundle ${bundle.name}`}
                disabled={remove.isPending}
                onClick={() => {
                  // oxlint-disable-next-line no-alert -- destructive action confirmation
                  if (window.confirm(`Delete bundle “${bundle.name}”?`)) {
                    remove.mutate({ id: bundle.id });
                  }
                }}
              >
                <Trash2Icon aria-hidden="true" />
              </Button>
            </div>
            <p className="text-muted-foreground mt-1 text-xs">
              {bundle.rationale}
            </p>
            <ol className="mt-2 divide-y text-xs">
              {bundle.documents.map((d) => (
                <li
                  key={d.documentId}
                  className="flex items-baseline justify-between gap-3 py-1.5"
                >
                  <Link
                    to="/admin/evals/label/$documentId"
                    params={{ documentId: d.documentId }}
                    className="min-w-0 truncate hover:underline"
                  >
                    <span className="text-muted-foreground mr-1.5 font-mono text-[10px]">
                      {d.eventGroup}
                    </span>
                    {d.title ?? d.documentId}
                  </Link>
                  <span className="flex shrink-0 items-baseline gap-2">
                    <span className="text-muted-foreground font-mono text-[10px]">
                      {d.sourceName} · {d.language ?? "?"}
                    </span>
                    <LabelState status={d.labelStatus} />
                  </span>
                </li>
              ))}
            </ol>
          </li>
        );
      })}
    </ul>
  );
};

const Runs = () => {
  const runs = useQuery(orpc.admin.evals.runs.queryOptions());
  if (runs.isPending) {
    return <TableSkeleton rows={4} />;
  }
  if (runs.isError) {
    return <EmptyState title="Runs unavailable" />;
  }
  if (runs.data.length === 0) {
    return <EmptyState title="No runs" />;
  }
  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead>Started</TableHead>
          <TableHead>Stage</TableHead>
          <TableHead>Status</TableHead>
          <TableHead>Metrics</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody className="font-mono text-[11px]">
        {runs.data.map((run) => (
          <TableRow key={run.id}>
            <TableCell className="whitespace-nowrap">
              <Link
                to="/admin/evals/runs/$runId"
                params={{ runId: run.id }}
                className="hover:underline"
              >
                {formatStamp(run.createdAt)}
              </Link>
            </TableCell>
            <TableCell>{evalStageNames[run.stage]}</TableCell>
            <TableCell
              className={cn(
                run.status === "failed" && "text-trust-doubtful",
                run.status === "running" && "text-trust-contested"
              )}
            >
              {run.status}
              {run.error ? (
                <div className="max-w-xs truncate">{run.error}</div>
              ) : null}
            </TableCell>
            <TableCell>
              <Metrics metrics={run.metrics} />
            </TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
};

// Each run calls the model over every gold document, so it starts only when confirmed.
const confirmSpend = (what: string): boolean =>
  // oxlint-disable-next-line no-alert -- spend confirmation
  window.confirm(
    `${what} calls the model and is charged to the daily budget. Start it?`
  );

const EvalsPage = () => {
  const queryClient = useQueryClient();
  const bundles = useQuery(orpc.admin.evals.bundles.queryOptions());
  // Stage runs score against gold bundles; with none there is nothing to measure.
  const noBundles = (bundles.data?.length ?? 0) === 0;
  const propose = useMutation(
    orpc.admin.evals.propose.mutationOptions({
      onSuccess: () => {
        toast.success("Bundles proposed");
        queryClient.invalidateQueries({ queryKey: orpc.admin.evals.key() });
      },
      onError: (error) => toast.error(error.message),
    })
  );
  const run = useMutation(
    orpc.admin.evals.run.mutationOptions({
      onSuccess: (_, input) => {
        toast.success(`${evalStageNames[input.stage]} run started`);
        queryClient.invalidateQueries({
          queryKey: orpc.admin.evals.runs.key(),
        });
      },
      onError: (error) => toast.error(error.message),
    })
  );
  const runningStage: EvalStage | undefined = run.isPending
    ? run.variables?.stage
    : undefined;

  return (
    <>
      <AdminTitle
        title="Evals"
        actions={
          <>
            <Button
              size="sm"
              variant="outline"
              onClick={() => {
                if (confirmSpend("Proposing bundles")) {
                  propose.mutate({});
                }
              }}
              disabled={propose.isPending}
            >
              <SparklesIcon aria-hidden="true" />
              {propose.isPending ? "Proposing" : "Propose bundles"}
            </Button>
            {evalStageOrder.map((stage) => (
              <Button
                key={stage}
                size="sm"
                onClick={() => {
                  if (confirmSpend(`A ${evalStageNames[stage]} run`)) {
                    run.mutate({ stage });
                  }
                }}
                disabled={run.isPending || noBundles}
                title={
                  noBundles ? "Propose and label gold bundles first" : undefined
                }
              >
                <PlayIcon aria-hidden="true" />
                {runningStage === stage ? "Starting" : evalStageNames[stage]}
              </Button>
            ))}
          </>
        }
      />
      <Section title="Runs" className="mt-0">
        <Runs />
      </Section>
      <Section title="Gold bundles">
        <Bundles />
      </Section>
    </>
  );
};

export const Route = createFileRoute("/_auth/admin/evals/")({
  component: EvalsPage,
});
