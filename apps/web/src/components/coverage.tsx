import { cn } from "@world-ledger/ui/lib/utils";
import { ArrowUpRightIcon, ChevronRightIcon } from "lucide-react";

import type { ReportRow } from "@/lib/api-types";
import { formatDate, plural } from "@/lib/format";
import { blocName, blocOrder, sortBlocs, sourceKindNames } from "@/lib/labels";

/** One square per bloc in a fixed order, filled where its outlets reported: the spread at a glance. */
export const BlocMap = ({
  blocs,
  className,
}: {
  blocs: readonly string[];
  className?: string;
}) => {
  const covered = new Set(blocs);
  return (
    <span
      className={cn(
        "inline-flex max-w-full flex-wrap items-center gap-[3px]",
        className
      )}
    >
      <span className="sr-only">
        Reported from{" "}
        {sortBlocs(blocs).map(blocName).join(", ") || "no bloc yet"}
      </span>
      {blocOrder.map((bloc) => (
        <span
          key={bloc}
          aria-hidden="true"
          title={blocName(bloc)}
          className={cn(
            "size-[7px] border",
            covered.has(bloc)
              ? "border-foreground/70 bg-foreground/70"
              : "border-foreground/20"
          )}
        />
      ))}
    </span>
  );
};

/** Bloc squares and "7 independent sources"; in full, the report count and the blocs by name too. */
export const CoverageLine = ({
  blocs,
  documentCount,
  originGroupCount,
  full = false,
  className,
}: {
  blocs: readonly string[];
  documentCount: number;
  originGroupCount: number;
  full?: boolean;
  className?: string;
}) => (
  <p
    className={cn(
      "text-muted-foreground flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs",
      className
    )}
  >
    <BlocMap blocs={blocs} />
    <span>
      {full ? `${plural(documentCount, "report")} · ` : null}
      {plural(originGroupCount, "independent source")}
    </span>
    {full && blocs.length > 0 ? (
      <span className="text-foreground/80">
        {sortBlocs(blocs).map(blocName).join(", ")}
      </span>
    ) : null}
  </p>
);

/** One outlet's articles, folded under its name. */
const Outlet = ({ articles }: { articles: ReportRow[] }) => {
  const [first] = articles;
  if (!first) {
    return null;
  }
  return (
    <details className="group">
      <summary className="hover:bg-muted/60 -mx-1.5 flex cursor-pointer list-none items-baseline gap-1.5 px-1.5 py-1 text-sm [&::-webkit-details-marker]:hidden">
        <ChevronRightIcon
          aria-hidden="true"
          className="text-muted-foreground size-3 shrink-0 self-center transition-transform group-open:rotate-90"
        />
        <span className="font-medium">{first.sourceName}</span>
        <span className="text-muted-foreground text-[11px]">
          {sourceKindNames[first.kind]}
        </span>
        <span className="text-muted-foreground ml-auto font-mono text-[11px] tabular-nums">
          {articles.length}
        </span>
      </summary>
      <ul className="mt-1 mb-2 ml-4.5 space-y-1.5">
        {articles.map((article) => (
          <li key={article.documentId}>
            <a
              href={article.url}
              target="_blank"
              rel="noopener noreferrer"
              className="text-muted-foreground hover:text-foreground block text-xs leading-snug underline-offset-2 hover:underline"
            >
              {article.title ?? "Article"}
              {article.publishedAt ? (
                <span className="ml-1 font-mono text-[10px]">
                  {formatDate(article.publishedAt)}
                </span>
              ) : null}
              <ArrowUpRightIcon
                aria-hidden="true"
                className="ml-0.5 inline size-3 align-[-2px]"
              />
            </a>
          </li>
        ))}
      </ul>
    </details>
  );
};

/** Outlets grouped by bloc, each opening to its articles, and the blocs not heard from yet. */
export const WhoIsReporting = ({ reports }: { reports: ReportRow[] }) => {
  const byBloc = new Map<string, Map<string, ReportRow[]>>();
  for (const report of reports) {
    const outlets = byBloc.get(report.bloc) ?? new Map<string, ReportRow[]>();
    outlets.set(report.sourceId, [
      ...(outlets.get(report.sourceId) ?? []),
      report,
    ]);
    byBloc.set(report.bloc, outlets);
  }
  const blocs = sortBlocs([...byBloc.keys()]);
  const silent = blocOrder.filter((bloc) => !byBloc.has(bloc));
  const origins = new Set(reports.map((r) => r.originGroup)).size;
  return (
    <div className="space-y-3">
      <p className="text-sm">
        {plural(reports.length, "report")} from{" "}
        {plural(origins, "independent source")} in{" "}
        {plural(blocs.length, "bloc")}.
      </p>
      <ul className="space-y-3">
        {blocs.map((bloc) => (
          <li key={bloc}>
            <h3 className="smallcaps text-muted-foreground text-[10px]">
              {blocName(bloc)}
            </h3>
            <ul>
              {[...(byBloc.get(bloc)?.entries() ?? [])].map(
                ([sourceId, articles]) => (
                  <li key={sourceId}>
                    <Outlet articles={articles} />
                  </li>
                )
              )}
            </ul>
          </li>
        ))}
      </ul>
      {silent.length > 0 ? (
        <p className="text-muted-foreground border-t border-dashed pt-2 text-xs">
          No reports yet from {silent.map(blocName).join(", ")}.
        </p>
      ) : null}
    </div>
  );
};
