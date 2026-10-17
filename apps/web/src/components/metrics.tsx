import { formatMetric, isRecord } from "@/lib/format";

const Metrics = ({ metrics }: { metrics: unknown }) => {
  if (!isRecord(metrics)) {
    return <span className="text-muted-foreground">–</span>;
  }
  return (
    <dl className="flex flex-wrap gap-x-4 gap-y-0.5">
      {Object.entries(metrics).map(([key, value]) => (
        <div key={key} className="flex gap-1">
          <dt className="text-muted-foreground">{key}</dt>
          <dd className="tabular-nums">{formatMetric(key, value)}</dd>
        </div>
      ))}
    </dl>
  );
};

export default Metrics;
