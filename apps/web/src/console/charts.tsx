import { dateLeaf } from "@world-ledger/reader/format";
import { useEffect, useRef, useState } from "react";
import type { RefObject } from "react";

// The console's charts (DESIGN.md §13.4, after the dataviz rules): stacked columns at most 24px
// wide with a 4px rounded top and a 2px gap between segments, hairline gridlines, compact ticks, a
// legend, a tooltip on each column (on keyboard focus too) listing every series and the total, and
// the same numbers as a table on request. Drawn in SVG to the panel's measured width.

export interface Series {
  key: string;
  label: string;
  color: string;
}

const HEIGHT = 168;
const MARGIN = { top: 10, right: 8, bottom: 22, left: 44 };
const MAX_BAR = 24;
const GAP = 2;
const RADIUS = 4;
// At most this many steps up the axis.
const MAX_STEPS = 5;
// The server draws to this width; the browser measures the panel and redraws to fit.
const DEFAULT_WIDTH = 640;
// A day's label needs about this much room; narrower bands label every second or third day.
const LABEL_WIDTH = 44;

export const useWidth = (ref: RefObject<HTMLElement | null>): number => {
  const [width, setWidth] = useState(DEFAULT_WIDTH);
  useEffect(() => {
    const element = ref.current;
    if (!element) {
      return;
    }
    const observer = new ResizeObserver(([entry]) => {
      if (entry) {
        setWidth(Math.round(entry.contentRect.width));
      }
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, [ref]);
  return width;
};

/** The axis in round steps (1, 2, 2.5 or 5 times a power of ten) from zero past the highest value. */
const niceScale = (value: number): { top: number; step: number } => {
  if (value <= 0) {
    return { top: 1, step: 0.25 };
  }
  const rough = value / MAX_STEPS;
  const power = 10 ** Math.floor(Math.log10(rough));
  const step =
    ([1, 2, 2.5, 5, 10].find((m) => m * power >= rough) ?? 10) * power;
  return { top: Math.ceil(value / step - 1e-9) * step, step };
};

const dayLabel = (day: string) => dateLeaf(day, "day").join(" ");

/** A column's path: square at the baseline, rounded at the top when it is the stack's last. */
const segmentPath = (
  x: number,
  y: number,
  w: number,
  h: number,
  rounded: boolean
): string => {
  if (!rounded || h <= RADIUS) {
    return `M${x},${y}h${w}v${h}h${-w}Z`;
  }
  const r = Math.min(RADIUS, w / 2);
  return `M${x},${y + h}V${y + r}Q${x},${y} ${x + r},${y}H${x + w - r}Q${x + w},${y} ${x + w},${y + r}V${y + h}Z`;
};

export const Legend = ({ series }: { series: readonly Series[] }) => (
  <ul className="text-rd-ink-2 flex flex-wrap gap-x-4 gap-y-1 text-[12px]">
    {series.map((s) => (
      <li key={s.key} className="flex items-center gap-1.5">
        <span
          aria-hidden="true"
          className="size-2.5 rounded-[3px]"
          style={{ background: s.color }}
        />
        {s.label}
      </li>
    ))}
  </ul>
);

export const ColumnChart = ({
  label,
  days,
  series,
  values,
  format,
  tick = format,
  limit,
  asTable = false,
}: {
  // What the chart shows, for screen readers and its table's caption.
  label: string;
  days: readonly string[];
  series: readonly Series[];
  // Each day's value for each series' key.
  values: Readonly<Record<string, Readonly<Record<string, number>>>>;
  format: (value: number) => string;
  // The axis's labels, rounder than the values where that reads better ($5, not $5.00).
  tick?: (value: number) => string;
  // A line across at a limit, such as the daily cap.
  limit?: { value: number; label: string };
  asTable?: boolean;
}) => {
  const frame = useRef<HTMLElement>(null);
  const width = useWidth(frame);
  const [active, setActive] = useState<number | null>(null);
  const totals = days.map((d) =>
    series.reduce((sum, s) => sum + (values[d]?.[s.key] ?? 0), 0)
  );
  const { top, step } = niceScale(Math.max(...totals, limit?.value ?? 0));
  const innerW = Math.max(1, width - MARGIN.left - MARGIN.right);
  const innerH = HEIGHT - MARGIN.top - MARGIN.bottom;
  const band = innerW / Math.max(1, days.length);
  const barW = Math.min(MAX_BAR, band * 0.62);
  const y = (v: number) => MARGIN.top + innerH - (v / top) * innerH;
  const ticks = Array.from(
    { length: Math.round(top / step) + 1 },
    (_, i) => i * step
  );
  const stride = Math.max(1, Math.ceil(LABEL_WIDTH / band));

  if (asTable) {
    return (
      <div className="overflow-x-auto">
        <table className="w-full text-[13px]">
          <caption className="sr-only">{label}</caption>
          <thead>
            <tr className="text-rd-ink-3 text-[12px]">
              <th scope="col" className="py-1.5 pr-3 text-left font-medium">
                Day
              </th>
              {series.map((s) => (
                <th
                  key={s.key}
                  scope="col"
                  className="py-1.5 pl-3 text-right font-medium"
                >
                  {s.label}
                </th>
              ))}
              <th scope="col" className="py-1.5 pl-3 text-right font-medium">
                Total
              </th>
            </tr>
          </thead>
          <tbody className="divide-rd-hair divide-y">
            {days.map((d, i) => (
              <tr key={d}>
                <th scope="row" className="py-1.5 pr-3 text-left font-normal">
                  {dayLabel(d)}
                </th>
                {series.map((s) => (
                  <td
                    key={s.key}
                    className="py-1.5 pl-3 text-right tabular-nums"
                  >
                    {format(values[d]?.[s.key] ?? 0)}
                  </td>
                ))}
                <td className="py-1.5 pl-3 text-right font-medium tabular-nums">
                  {format(totals[i] ?? 0)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    );
  }

  const activeDay = active === null ? null : days[active];
  return (
    <figure ref={frame} className="relative">
      <figcaption className="sr-only">{label}</figcaption>
      <svg
        aria-hidden="true"
        width={width}
        height={HEIGHT}
        className="block max-w-full overflow-visible"
      >
        {ticks.map((t) => (
          <g key={t}>
            <line
              x1={MARGIN.left}
              x2={width - MARGIN.right}
              y1={y(t)}
              y2={y(t)}
              stroke="var(--rd-hair)"
              strokeWidth={1}
            />
            <text
              x={MARGIN.left - 8}
              y={y(t)}
              dy="0.32em"
              textAnchor="end"
              className="fill-rd-ink-3 text-[11px] tabular-nums"
            >
              {tick(t)}
            </text>
          </g>
        ))}
        {days.map((d, i) => {
          const x = MARGIN.left + i * band + (band - barW) / 2;
          let base = 0;
          const shown = series.filter((s) => (values[d]?.[s.key] ?? 0) > 0);
          const last = shown.at(-1)?.key;
          return (
            <g key={d} opacity={active === null || active === i ? 1 : 0.55}>
              {shown.map((s) => {
                const v = values[d]?.[s.key] ?? 0;
                const y0 = y(base + v);
                const h = y(base) - y0;
                base += v;
                const gap = s.key === shown[0]?.key ? 0 : GAP;
                return (
                  <path
                    key={s.key}
                    d={segmentPath(
                      x,
                      y0,
                      barW,
                      Math.max(0, h - gap),
                      s.key === last
                    )}
                    fill={s.color}
                  />
                );
              })}
              {(days.length - 1 - i) % stride === 0 && (
                <text
                  x={x + barW / 2}
                  y={HEIGHT - 6}
                  textAnchor="middle"
                  className="fill-rd-ink-3 text-[11px]"
                >
                  {dayLabel(d)}
                </text>
              )}
            </g>
          );
        })}
        {limit && limit.value <= top && (
          <g>
            <line
              x1={MARGIN.left}
              x2={width - MARGIN.right}
              y1={y(limit.value)}
              y2={y(limit.value)}
              stroke="var(--rd-ink-3)"
              strokeWidth={1}
            />
            <text
              x={width - MARGIN.right}
              y={y(limit.value) - 4}
              textAnchor="end"
              className="fill-rd-ink-2 text-[11px] font-medium"
            >
              {limit.label}
            </text>
          </g>
        )}
      </svg>
      {days.map((d, i) => (
        <button
          key={d}
          type="button"
          aria-label={`${dayLabel(d)}: ${series
            .map((s) => `${s.label} ${format(values[d]?.[s.key] ?? 0)}`)
            .join(", ")}`}
          className="rd-focus absolute rounded-md"
          style={{
            left: MARGIN.left + i * band,
            top: MARGIN.top,
            width: band,
            height: innerH,
          }}
          onPointerEnter={() => setActive(i)}
          onPointerLeave={() => setActive(null)}
          onFocus={() => setActive(i)}
          onBlur={() => setActive(null)}
        />
      ))}
      {active !== null && activeDay && (
        <div
          role="tooltip"
          className="rd-peek pointer-events-none absolute z-10 min-w-40 rounded-xl px-3 py-2 text-[12px]"
          style={{
            left: Math.min(
              width - 168,
              Math.max(0, MARGIN.left + active * band + band / 2 - 84)
            ),
            top: 0,
          }}
        >
          <div className="text-rd-ink-3 mb-1">{dayLabel(activeDay)}</div>
          {series.map((s) => (
            <div key={s.key} className="flex items-center gap-2">
              <span
                aria-hidden="true"
                className="h-0.5 w-3 rounded-full"
                style={{ background: s.color }}
              />
              <span className="text-rd-ink font-semibold tabular-nums">
                {format(values[activeDay]?.[s.key] ?? 0)}
              </span>
              <span className="text-rd-ink-3">{s.label}</span>
            </div>
          ))}
          <div className="border-rd-hair text-rd-ink mt-1 border-t pt-1 font-semibold tabular-nums">
            {format(totals[active] ?? 0)}{" "}
            <span className="text-rd-ink-3 font-normal">in all</span>
          </div>
        </div>
      )}
    </figure>
  );
};

/** A small trend under a stat: the days as a line, today's point marked. */
export const Sparkline = ({
  values,
  label,
}: {
  values: readonly number[];
  label: string;
}) => {
  const width = 120;
  const height = 24;
  const top = Math.max(...values, 0) || 1;
  const step = values.length > 1 ? width / (values.length - 1) : width;
  const points = values.map(
    (v, i) => [i * step, height - 2 - (v / top) * (height - 4)] as const
  );
  const last = points.at(-1);
  return (
    <>
      <span className="sr-only">{label}</span>
      <svg
        aria-hidden="true"
        viewBox={`0 0 ${width} ${height}`}
        className="mt-1 h-6 w-full"
        preserveAspectRatio="none"
      >
        <polyline
          points={points.map(([x, y]) => `${x},${y}`).join(" ")}
          fill="none"
          stroke="var(--rd-ink-3)"
          strokeWidth={1.5}
          strokeLinejoin="round"
          strokeLinecap="round"
          vectorEffect="non-scaling-stroke"
        />
        {last && (
          <circle
            cx={last[0]}
            cy={last[1]}
            r={2.5}
            fill="var(--rd-accent)"
            vectorEffect="non-scaling-stroke"
          />
        )}
      </svg>
    </>
  );
};
