import { formatMetric, isRatioMetric, isRecord } from "@/lib/format";

const PERCENT = 100;

const formatDelta = (key: string, delta: number): string => {
  const sign = delta > 0 ? "+" : "";
  return isRatioMetric(key)
    ? `${sign}${(delta * PERCENT).toFixed(1)} pts`
    : `${sign}${delta}`;
};

/** Eval metrics; with a baseline, each number carries its change since that run. */
const Metrics = ({
  metrics,
  baseline,
}: {
  metrics: unknown;
  baseline?: unknown;
}) => {
  if (!isRecord(metrics)) {
    return <span className="text-muted-foreground">–</span>;
  }
  const before = isRecord(baseline) ? baseline : {};
  return (
    <dl className="flex flex-wrap gap-x-4 gap-y-0.5">
      {Object.entries(metrics).map(([key, value]) => {
        const previous = before[key];
        const delta =
          typeof value === "number" && typeof previous === "number"
            ? value - previous
            : null;
        return (
          <div key={key} className="flex gap-1">
            <dt className="text-muted-foreground">{key}</dt>
            <dd className="tabular-nums">
              {formatMetric(key, value)}
              {delta ? (
                <span className="text-muted-foreground ml-1">
                  {formatDelta(key, delta)}
                </span>
              ) : null}
            </dd>
          </div>
        );
      })}
    </dl>
  );
};

export default Metrics;
