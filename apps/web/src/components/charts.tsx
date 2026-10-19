import { cn } from "@world-ledger/ui/lib/utils";
import type { ReactNode } from "react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Line,
  LineChart,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import type { TooltipContentProps } from "recharts";

/**
 * Charts for the console, one per kind of data:
 * - amounts over time (spend, documents, calls): columns, stacked when the parts add up;
 * - rates and durations over time: lines, which do not imply a sum;
 * - comparisons between named things (stages, models, blocs): horizontal bars, longest first.
 * Pies are not used: lengths compare more accurately than angles.
 */

const SERIES_COUNT = 8;
const seriesColor = (index: number) =>
  `var(--series-${(index % SERIES_COUNT) + 1})`;

export interface Series {
  key: string;
  label: string;
  // A CSS colour; the palette's next ink when absent.
  color?: string;
}

type Datum = Record<string, string | number | null>;

const AXIS = {
  stroke: "var(--border)",
  tick: {
    fill: "var(--muted-foreground)",
    fontSize: 10,
    fontFamily: "var(--font-mono)",
  },
  tickLine: false,
  axisLine: false,
} as const;

const colorOf = (series: Series[], index: number) =>
  series[index]?.color ?? seriesColor(index);

/** The figure around a chart: a short heading, a sentence on how to read it, and a key. */
export const ChartFrame = ({
  title,
  description,
  series,
  empty,
  children,
  className,
}: {
  title: string;
  description?: ReactNode;
  series?: Series[];
  // Shown in place of the chart when there is nothing to plot.
  empty?: string;
  children: ReactNode;
  className?: string;
}) => (
  <figure className={cn("min-w-0", className)}>
    <figcaption className="mb-2">
      <h3 className="text-sm font-medium">{title}</h3>
      {description ? (
        <p className="text-muted-foreground text-xs">{description}</p>
      ) : null}
      {series && series.length > 1 && !empty ? (
        <ul className="mt-1.5 flex flex-wrap gap-x-3 gap-y-1">
          {series.map((s, i) => (
            <li
              key={s.key}
              className="text-muted-foreground flex items-center gap-1.5 text-[11px]"
            >
              <span
                aria-hidden="true"
                className="size-2.5"
                style={{ background: colorOf(series, i) }}
              />
              {s.label}
            </li>
          ))}
        </ul>
      ) : null}
    </figcaption>
    {empty ? (
      <p className="font-display text-muted-foreground border-t py-6 text-sm italic">
        {empty}
      </p>
    ) : (
      children
    )}
  </figure>
);

const ChartTooltip = ({
  active,
  payload,
  label,
  format,
  labelFormat,
  total,
}: Partial<TooltipContentProps> & {
  format: (value: number) => string;
  labelFormat?: (value: string | number) => string;
  total: boolean;
}) => {
  if (!(active && payload) || payload.length === 0) {
    return null;
  }
  const rows = payload.filter((item) => Number(item.value ?? 0) !== 0);
  const sum = payload.reduce((acc, item) => acc + Number(item.value ?? 0), 0);
  const heading =
    label === undefined ? "" : (labelFormat?.(label) ?? String(label));
  return (
    <div className="bg-popover text-popover-foreground border px-2.5 py-1.5 text-[11px] shadow-sm">
      <p className="mb-1 font-medium">{heading}</p>
      <ul className="space-y-0.5">
        {(rows.length > 0 ? rows : payload).toReversed().map((item) => (
          <li key={String(item.dataKey)} className="flex items-center gap-2">
            <span
              aria-hidden="true"
              className="size-2"
              style={{ background: item.color }}
            />
            <span className="text-muted-foreground">{item.name}</span>
            <span className="ml-auto pl-3 font-mono tabular-nums">
              {format(Number(item.value ?? 0))}
            </span>
          </li>
        ))}
      </ul>
      {total && payload.length > 1 ? (
        <p className="mt-1 flex justify-between border-t pt-1 font-mono tabular-nums">
          <span className="text-muted-foreground font-sans">Total</span>
          {format(sum)}
        </p>
      ) : null}
    </div>
  );
};

interface TimeChartProps {
  data: Datum[];
  // The key holding each point's time or category on the x axis.
  x: string;
  series: Series[];
  format: (value: number) => string;
  xFormat?: (value: string | number) => string;
  // The tooltip's heading; the x axis's own format when absent.
  labelFormat?: (value: string | number) => string;
  height?: number;
}

const DEFAULT_HEIGHT = 200;
const Y_WIDTH = 52;

/** Amounts per period. Stacked, the column's height is the period's total. */
export const ColumnChart = ({
  data,
  x,
  series,
  format,
  xFormat,
  labelFormat,
  stacked = true,
  height = DEFAULT_HEIGHT,
}: TimeChartProps & { stacked?: boolean }) => (
  <BarChart
    responsive
    data={data}
    style={{ width: "100%", height }}
    margin={{ top: 4, right: 16, bottom: 0, left: 0 }}
    barCategoryGap="18%"
  >
    <CartesianGrid vertical={false} stroke="var(--border)" />
    <XAxis dataKey={x} {...AXIS} tickFormatter={xFormat} minTickGap={16} />
    <YAxis {...AXIS} width={Y_WIDTH} tickFormatter={format} />
    <Tooltip
      cursor={{ fill: "var(--muted)", opacity: 0.6 }}
      content={
        <ChartTooltip
          format={format}
          labelFormat={labelFormat ?? xFormat}
          total={stacked}
        />
      }
    />
    {series.map((s, i) => (
      <Bar
        key={s.key}
        dataKey={s.key}
        name={s.label}
        stackId={stacked ? "total" : undefined}
        fill={colorOf(series, i)}
        isAnimationActive={false}
      />
    ))}
  </BarChart>
);

/** Rates and durations over time: each series its own line, nothing summed. */
export const LineSeriesChart = ({
  data,
  x,
  series,
  format,
  xFormat,
  labelFormat,
  height = DEFAULT_HEIGHT,
}: TimeChartProps) => (
  <LineChart
    responsive
    data={data}
    style={{ width: "100%", height }}
    margin={{ top: 4, right: 16, bottom: 0, left: 0 }}
  >
    <CartesianGrid vertical={false} stroke="var(--border)" />
    <XAxis dataKey={x} {...AXIS} tickFormatter={xFormat} minTickGap={16} />
    <YAxis {...AXIS} width={Y_WIDTH} tickFormatter={format} />
    <Tooltip
      cursor={{ stroke: "var(--border)" }}
      content={
        <ChartTooltip
          format={format}
          labelFormat={labelFormat ?? xFormat}
          total={false}
        />
      }
    />
    {series.map((s, i) => (
      <Line
        key={s.key}
        dataKey={s.key}
        name={s.label}
        stroke={colorOf(series, i)}
        strokeWidth={1.75}
        dot={false}
        connectNulls={false}
        isAnimationActive={false}
      />
    ))}
  </LineChart>
);

const BAR_ROW = 22;
const LABEL_WIDTH = 112;

/** Named things compared, longest first; more than one series sits side by side. */
export const RankingChart = ({
  data,
  label,
  series,
  format,
  stacked = false,
}: {
  data: Datum[];
  // The key holding each bar's name.
  label: string;
  series: Series[];
  format: (value: number) => string;
  stacked?: boolean;
}) => {
  const rowHeight = stacked ? BAR_ROW : BAR_ROW * Math.max(1, series.length);
  return (
    <BarChart
      responsive
      layout="vertical"
      data={data}
      style={{ width: "100%", height: data.length * rowHeight + 28 }}
      margin={{ top: 0, right: 20, bottom: 0, left: 0 }}
      barCategoryGap="20%"
    >
      <CartesianGrid horizontal={false} stroke="var(--border)" />
      <XAxis type="number" {...AXIS} tickFormatter={format} />
      <YAxis
        type="category"
        dataKey={label}
        {...AXIS}
        width={LABEL_WIDTH}
        interval={0}
      />
      <Tooltip
        cursor={{ fill: "var(--muted)", opacity: 0.6 }}
        content={<ChartTooltip format={format} total={stacked} />}
      />
      {series.map((s, i) => (
        <Bar
          key={s.key}
          dataKey={s.key}
          name={s.label}
          stackId={stacked ? "total" : undefined}
          fill={colorOf(series, i)}
          isAnimationActive={false}
        />
      ))}
    </BarChart>
  );
};
