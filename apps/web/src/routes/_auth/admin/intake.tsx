import { useQuery } from "@tanstack/react-query";
import { Link, createFileRoute } from "@tanstack/react-router";
import { NativeSelect } from "@world-ledger/ui/components/native-select";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@world-ledger/ui/components/table";
import { cn } from "@world-ledger/ui/lib/utils";
import { useId } from "react";
import { z } from "zod";

import AdminTitle from "@/components/admin-title";
import EmptyState from "@/components/empty-state";
import Field from "@/components/field";
import { TableSkeleton } from "@/components/skeletons";
import {
  formatCompact,
  formatCount,
  formatDate,
  formatUsd,
  formatUsdPrecise,
} from "@/lib/format";
import { blocNames } from "@/lib/labels";
import { orpc } from "@/utils/orpc";

const WINDOWS = [1, 3, 7, 14] as const;
const DEFAULT_DAYS = 1;

const searchSchema = z.object({
  days: z.coerce.number().int().min(1).max(14).optional(),
});

const perDay = (count: number, days: number) =>
  (count / days).toFixed(days === 1 ? 0 : 1);

/** Inflow per source over a window, and what processing it would cost at the measured rate. */
const IntakePage = () => {
  const id = useId();
  const search = Route.useSearch();
  const navigate = Route.useNavigate();
  const days = search.days ?? DEFAULT_DAYS;
  const intake = useQuery(orpc.admin.intake.queryOptions({ input: { days } }));
  const { data } = intake;

  return (
    <>
      <AdminTitle
        title="Intake"
        actions={
          <Field label="Window" htmlFor={`${id}-days`}>
            <NativeSelect
              id={`${id}-days`}
              value={String(days)}
              onChange={(e) =>
                navigate({ search: { days: Number(e.target.value) } })
              }
              className="w-32"
            >
              {WINDOWS.map((w) => (
                <option key={w} value={w}>
                  {w === 1 ? "Last day" : `Last ${w} days`}
                </option>
              ))}
            </NativeSelect>
          </Field>
        }
      />
      {intake.isPending ? <TableSkeleton /> : null}
      {intake.isError ? <EmptyState title="Intake unavailable" /> : null}
      {data && data.sources.length === 0 ? (
        <EmptyState title="No documents in this window" />
      ) : null}
      {data && data.sources.length > 0 ? (
        <>
          <section
            aria-label="Totals"
            className="mb-6 grid gap-4 sm:grid-cols-3"
          >
            <div>
              <div className="text-muted-foreground text-xs">
                Captured per day
              </div>
              <div className="font-mono text-2xl tabular-nums">
                {perDay(data.totals.captured, days)}
              </div>
              <div className="text-muted-foreground text-xs">
                {formatCount(data.totals.captured)} in{" "}
                {days === 1 ? "a day" : `${days} days`}, from{" "}
                {formatCount(data.sources.length)} sources
              </div>
            </div>
            <div>
              <div className="text-muted-foreground text-xs">
                Cost to process, per day
              </div>
              <div className="font-mono text-2xl tabular-nums">
                {data.projectedUsdPerDay === null
                  ? "–"
                  : formatUsd(data.projectedUsdPerDay)}
              </div>
              <div className="text-muted-foreground text-xs">
                {data.cost
                  ? `${formatUsdPrecise(data.cost.perDocument)} per document, measured over the last ${formatCount(data.cost.documents)} processed since ${formatDate(data.cost.from)}`
                  : "No processed documents to measure yet"}
              </div>
            </div>
            <div>
              <div className="text-muted-foreground text-xs">Not processed</div>
              <div className="font-mono text-2xl tabular-nums">
                {formatCount(data.totals.skipped + data.totals.failed)}
              </div>
              <div className="text-muted-foreground text-xs">
                {formatCount(data.totals.skipped)} copies skipped,{" "}
                {formatCount(data.totals.failed)} without a body
              </div>
            </div>
          </section>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Source</TableHead>
                <TableHead className="text-right">Documents</TableHead>
                <TableHead className="text-right">Captured</TableHead>
                <TableHead className="text-right">Per day</TableHead>
                <TableHead className="text-right">Skipped</TableHead>
                <TableHead className="text-right">No body</TableHead>
                <TableHead className="text-right">Avg chars</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {data.sources.map((row) => (
                <TableRow key={row.sourceId}>
                  <TableCell>
                    <Link
                      to="/admin/documents"
                      search={{ sourceId: row.sourceId }}
                      className="font-medium hover:underline"
                    >
                      {row.name}
                    </Link>
                    <div className="text-muted-foreground text-[11px]">
                      {blocNames[row.bloc] ?? row.bloc}
                    </div>
                  </TableCell>
                  <TableCell className="text-right font-mono tabular-nums">
                    {formatCount(row.documents)}
                  </TableCell>
                  <TableCell className="text-right font-mono tabular-nums">
                    {formatCount(row.captured)}
                  </TableCell>
                  <TableCell className="text-right font-mono tabular-nums">
                    {perDay(row.captured, days)}
                  </TableCell>
                  <TableCell className="text-muted-foreground text-right font-mono tabular-nums">
                    {formatCount(row.skipped)}
                  </TableCell>
                  <TableCell
                    className={cn(
                      "text-right font-mono tabular-nums",
                      row.failed > 0
                        ? "text-trust-doubtful"
                        : "text-muted-foreground/50"
                    )}
                  >
                    {formatCount(row.failed)}
                  </TableCell>
                  <TableCell className="text-muted-foreground text-right font-mono tabular-nums">
                    {row.captured > 0
                      ? formatCompact(row.capturedChars / row.captured)
                      : "–"}
                  </TableCell>
                </TableRow>
              ))}
              <TableRow className="border-rule border-t-2 font-medium">
                <TableCell>All sources</TableCell>
                <TableCell className="text-right font-mono tabular-nums">
                  {formatCount(data.totals.documents)}
                </TableCell>
                <TableCell className="text-right font-mono tabular-nums">
                  {formatCount(data.totals.captured)}
                </TableCell>
                <TableCell className="text-right font-mono tabular-nums">
                  {perDay(data.totals.captured, days)}
                </TableCell>
                <TableCell className="text-right font-mono tabular-nums">
                  {formatCount(data.totals.skipped)}
                </TableCell>
                <TableCell className="text-right font-mono tabular-nums">
                  {formatCount(data.totals.failed)}
                </TableCell>
                <TableCell />
              </TableRow>
            </TableBody>
          </Table>
        </>
      ) : null}
    </>
  );
};

export const Route = createFileRoute("/_auth/admin/intake")({
  validateSearch: searchSchema,
  component: IntakePage,
});
