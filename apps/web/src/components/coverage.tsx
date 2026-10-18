import { cn } from "@world-ledger/ui/lib/utils";
import { ArrowUpRightIcon } from "lucide-react";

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
    <span className={cn("inline-flex items-center gap-[3px]", className)}>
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

/** "10 reports · 7 independent sources · West, Gulf, Russia". */
export const CoverageLine = ({
  blocs,
  documentCount,
  originGroupCount,
  className,
}: {
  blocs: readonly string[];
  documentCount: number;
  originGroupCount: number;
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
      {plural(documentCount, "report")} ·{" "}
      {plural(originGroupCount, "independent source")}
    </span>
    {blocs.length > 0 ? (
      <span className="text-foreground/80">
        {sortBlocs(blocs).map(blocName).join(", ")}
      </span>
    ) : null}
  </p>
);

/** Outlets grouped by bloc, each with its articles, and the blocs not heard from yet. */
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
    <div className="space-y-4">
      <p className="text-sm">
        {plural(reports.length, "report")} from{" "}
        {plural(origins, "independent source")} in{" "}
        {plural(blocs.length, "bloc")}.
      </p>
      <ul className="space-y-4">
        {blocs.map((bloc) => (
          <li key={bloc}>
            <h3 className="smallcaps text-muted-foreground mb-1.5 text-[10px]">
              {blocName(bloc)}
            </h3>
            <ul className="space-y-2">
              {[...(byBloc.get(bloc)?.values() ?? [])].map((articles) => {
                const [first] = articles;
                if (!first) {
                  return null;
                }
                return (
                  <li key={first.sourceId}>
                    <p className="flex flex-wrap items-baseline gap-x-1.5 text-sm font-medium">
                      {first.sourceName}
                      <span className="text-muted-foreground text-[11px] font-normal">
                        {sourceKindNames[first.kind]}
                      </span>
                    </p>
                    <ul className="mt-0.5 space-y-1">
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
                  </li>
                );
              })}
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
