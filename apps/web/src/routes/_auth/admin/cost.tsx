import { useQuery } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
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
import { Section } from "@/components/page";
import { TableSkeleton } from "@/components/skeletons";
import { RefLink } from "@/components/target-link";
import {
  formatCompact,
  formatCount,
  formatStamp,
  formatUsd,
  formatUsdPrecise,
} from "@/lib/format";
import { orpc } from "@/utils/orpc";

// Rough chars per output token for JSON answers; the rest of the output tokens are thinking.
const CHARS_PER_TOKEN = 3.5;

const thinkingShare = (
  outputTokens: number | null,
  outputChars: number | null
) => {
  if (!(outputTokens && outputChars)) {
    return "–";
  }
  const visible = outputChars / CHARS_PER_TOKEN;
  return `${Math.round(Math.max(0, 1 - visible / outputTokens) * 100)}%`;
};

const CostPage = () => {
  const cost = useQuery(orpc.admin.cost.queryOptions());
  if (cost.isPending) {
    return (
      <>
        <AdminTitle title="Cost" />
        <TableSkeleton />
      </>
    );
  }
  if (cost.isError) {
    return <EmptyState title="Cost unavailable" />;
  }
  const { daily, recentErrors } = cost.data;
  const days = [...new Set(daily.map((d) => d.day))];
  const totals = days.map((day) => ({
    day,
    usd: daily
      .filter((d) => d.day === day)
      .reduce((sum, d) => sum + (d.usd ?? 0), 0),
  }));
  const max = Math.max(...totals.map((t) => t.usd), 0);

  return (
    <>
      <AdminTitle title="Cost" />
      {daily.length === 0 ? (
        <EmptyState title="No model calls" />
      ) : (
        <>
          <figure aria-label="Daily spend">
            <ol className="border-rule flex h-32 items-end gap-1 border-b">
              {totals.toReversed().map((t) => (
                <li
                  key={t.day}
                  className="flex h-full flex-1 flex-col justify-end"
                  title={`${t.day}: ${formatUsd(t.usd)}`}
                >
                  <span
                    className="bg-foreground/80 block"
                    style={{
                      height: `${max > 0 ? Math.max((t.usd / max) * 100, 1) : 0}%`,
                    }}
                  />
                  <span className="sr-only">
                    {t.day} {formatUsd(t.usd)}
                  </span>
                </li>
              ))}
            </ol>
            <figcaption className="text-muted-foreground mt-1 flex justify-between font-mono text-[10px]">
              <span>{totals.at(-1)?.day}</span>
              <span>max {formatUsd(max)}/day</span>
              <span>{totals[0]?.day}</span>
            </figcaption>
          </figure>
          <Section title="By day and stage">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Day</TableHead>
                  <TableHead>Stage</TableHead>
                  <TableHead>Model</TableHead>
                  <TableHead>Effort</TableHead>
                  <TableHead className="text-right">Calls</TableHead>
                  <TableHead className="text-right">In</TableHead>
                  <TableHead className="text-right">Out</TableHead>
                  <TableHead className="text-right">Thinking</TableHead>
                  <TableHead className="text-right">Cache read</TableHead>
                  <TableHead className="text-right">Cache write</TableHead>
                  <TableHead className="text-right">Latency</TableHead>
                  <TableHead className="text-right">Spend</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody className="font-mono text-[11px] tabular-nums">
                {daily.map((row) => (
                  <TableRow
                    key={`${row.day}-${row.stage}-${row.model}-${row.effort}`}
                  >
                    <TableCell className="whitespace-nowrap">
                      {row.day}
                    </TableCell>
                    <TableCell>{row.stage}</TableCell>
                    <TableCell className="text-muted-foreground">
                      {row.model}
                    </TableCell>
                    <TableCell className="text-muted-foreground">
                      {row.effort ?? "–"}
                    </TableCell>
                    <TableCell className="text-right">
                      {formatCount(row.calls)}
                    </TableCell>
                    <TableCell className="text-right">
                      {formatCompact(row.inputTokens)}
                    </TableCell>
                    <TableCell className="text-right">
                      {formatCompact(row.outputTokens)}
                    </TableCell>
                    <TableCell className="text-right">
                      {thinkingShare(row.outputTokens, row.outputChars)}
                    </TableCell>
                    <TableCell className="text-right">
                      {formatCompact(row.cacheReadTokens)}
                    </TableCell>
                    <TableCell className="text-right">
                      {formatCompact(row.cacheWriteTokens)}
                    </TableCell>
                    <TableCell className="text-right">
                      {formatCount(Math.round(row.latencyMs ?? 0))} ms
                    </TableCell>
                    <TableCell className="text-right">
                      {formatUsdPrecise(row.usd)}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </Section>
        </>
      )}
      <Section title="Recent errors">
        {recentErrors.length === 0 ? (
          <EmptyState title="No errors" />
        ) : (
          <ul className="divide-y">
            {recentErrors.map((call) => (
              <li key={call.id} className="py-2">
                <p className="text-muted-foreground font-mono text-[11px]">
                  {formatStamp(call.createdAt)} · {call.stage} · {call.model}
                  {call.refId ? (
                    <>
                      {" · "}
                      <RefLink refId={call.refId} />
                    </>
                  ) : null}
                </p>
                <p className="text-trust-doubtful mt-0.5 font-mono text-xs break-words">
                  {call.error}
                </p>
              </li>
            ))}
          </ul>
        )}
      </Section>
    </>
  );
};

export const Route = createFileRoute("/_auth/admin/cost")({
  component: CostPage,
});
