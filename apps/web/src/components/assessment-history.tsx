import { cn } from "@world-ledger/ui/lib/utils";

import type { AssessmentRow } from "@/lib/api-types";
import { formatStamp, humanize, isRecord } from "@/lib/format";

import EmptyState from "./empty-state";
import FoldedText from "./folded-text";
import { TrustBadge } from "./trust-badge";

interface Incentive {
  party: string;
  interest: string;
  alignment: string;
}

const isIncentive = (value: unknown): value is Incentive =>
  isRecord(value) &&
  typeof value.party === "string" &&
  typeof value.interest === "string" &&
  typeof value.alignment === "string";

const alignmentTone: Record<string, string> = {
  against_interest: "text-trust-confirmed",
  neutral: "text-muted-foreground",
  self_serving: "text-trust-doubtful",
};

const formatValue = (value: unknown): string => {
  if (typeof value === "string") {
    return humanize(value);
  }
  if (typeof value === "boolean") {
    return value ? "yes" : "no";
  }
  return String(value);
};

const Assessment = ({
  assessment,
  latest,
}: {
  assessment: AssessmentRow;
  latest: boolean;
}) => {
  const dimensions = isRecord(assessment.dimensions)
    ? Object.entries(assessment.dimensions)
    : [];
  const incentives = Array.isArray(assessment.incentives)
    ? assessment.incentives.filter(isIncentive)
    : [];
  return (
    <li className={cn("py-4", !latest && "opacity-80")}>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <TrustBadge label={assessment.label} />
        <span className="text-muted-foreground font-mono text-[11px]">
          v{assessment.version} · {formatStamp(assessment.createdAt)} ·{" "}
          {assessment.model} · {assessment.rulesVersion}
        </span>
        {latest ? (
          <span className="smallcaps text-press text-[10px]">Latest</span>
        ) : null}
      </div>
      <div className="mt-3 grid gap-4 md:grid-cols-[14rem_minmax(0,1fr)]">
        {dimensions.length > 0 ? (
          <table className="h-fit w-full text-[11px]">
            <caption className="sr-only">Dimensions</caption>
            <tbody>
              {dimensions.map(([key, value]) => (
                <tr key={key} className="border-b border-dashed last:border-0">
                  <th
                    scope="row"
                    className="text-muted-foreground py-1 pr-2 text-left font-normal"
                  >
                    {humanize(key)}
                  </th>
                  <td className="py-1 text-right font-mono">
                    {formatValue(value)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : null}
        <div className="min-w-0 space-y-3">
          <FoldedText
            text={assessment.rationale}
            more="Read the reasoning"
            className="font-display text-[15px] leading-relaxed"
          />
          {incentives.length > 0 ? (
            <ul className="space-y-1.5" aria-label="Incentives">
              {incentives.map((incentive) => (
                <li key={incentive.party} className="text-xs leading-relaxed">
                  <span className="font-medium">{incentive.party}</span>{" "}
                  <span
                    className={cn(
                      "smallcaps text-[10px]",
                      alignmentTone[incentive.alignment]
                    )}
                  >
                    {humanize(incentive.alignment)}
                  </span>
                  <span className="text-muted-foreground">
                    {" "}
                    {incentive.interest}
                  </span>
                </li>
              ))}
            </ul>
          ) : null}
        </div>
      </div>
    </li>
  );
};

/** Append-only assessments, latest first. */
const AssessmentHistory = ({
  assessments,
}: {
  assessments: AssessmentRow[];
}) => {
  if (assessments.length === 0) {
    return <EmptyState title="Not assessed yet" />;
  }
  const sorted = assessments.toSorted((a, b) => b.version - a.version);
  return (
    <ol className="divide-y">
      {sorted.map((assessment, index) => (
        <Assessment
          key={assessment.id}
          assessment={assessment}
          latest={index === 0}
        />
      ))}
    </ol>
  );
};

export default AssessmentHistory;
