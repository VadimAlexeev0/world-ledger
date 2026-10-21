import { formatDay } from "@world-ledger/reader/format";
import { layoutSeries } from "@world-ledger/reader/geometry/chart";
import type { TileOf } from "@world-ledger/reader/views/blocks";
import { cn } from "@world-ledger/ui/lib/utils";
import { useMemo } from "react";

import { SERIES_COLOURS } from "./series-colours";
import { useSize } from "./use-size";

// The chart itself, with its scales (d3-scale and its formats, about 15KB gzipped): it loads with
// the first chart a reader meets, not with every page (DESIGN.md §11.3).

type Content = TileOf<"figures_over_time">;

const compact = new Intl.NumberFormat("en-GB", {
  notation: "compact",
  maximumFractionDigits: 1,
});

/** Lines on one shared axis from zero, labelled directly at their ends. */
export const SeriesChartView = ({
  content,
  detailed,
  className,
}: {
  content: Content;
  detailed: boolean;
  className?: string;
}) => {
  const [ref, { width, height }] = useSize<HTMLDivElement>();
  const layout = useMemo(
    () =>
      width > 0 && height > 0
        ? layoutSeries(content.series, width, height, {
            top: 10,
            right: 44,
            bottom: 22,
            left: detailed ? 40 : 28,
          })
        : null,
    [content.series, width, height, detailed]
  );
  return (
    <div ref={ref} className={cn("relative min-h-0 flex-1", className)}>
      {layout && (
        <svg
          width={width}
          height={height}
          className="absolute inset-0 overflow-visible"
          aria-hidden="true"
        >
          {layout.yTicks.map((t) => (
            <g key={t.value}>
              <line
                x1={layout.plot.left}
                x2={layout.plot.right}
                y1={t.y}
                y2={t.y}
                stroke="var(--rd-hair)"
              />
              <text
                x={layout.plot.left - 8}
                y={t.y}
                dy="0.32em"
                textAnchor="end"
                className="fill-rd-ink-3 text-[11px]"
              >
                {compact.format(t.value)}
              </text>
            </g>
          ))}
          {[layout.xTicks[0], layout.xTicks.at(-1)].flatMap((t, i) =>
            t ? (
              <text
                key={t.at}
                x={t.x}
                y={layout.plot.bottom + 16}
                textAnchor={i === 0 ? "start" : "end"}
                className="fill-rd-ink-3 text-[11px]"
              >
                {formatDay(t.at)}
              </text>
            ) : (
              []
            )
          )}
          {layout.series.map((s, i) => {
            const colour = SERIES_COLOURS[i % SERIES_COLOURS.length];
            const last = s.points.at(-1);
            const lastValue = content.series[i]?.points.at(-1)?.value;
            return (
              <g key={content.series[i]?.name ?? i}>
                <path
                  d={s.d}
                  fill="none"
                  stroke={colour}
                  strokeWidth={2}
                  strokeLinejoin="round"
                  strokeLinecap="round"
                />
                {s.points.map((p) => (
                  <circle
                    key={`${p.x}-${p.y}`}
                    cx={p.x}
                    cy={p.y}
                    r={3}
                    fill={colour}
                    stroke="var(--rd-tile)"
                    strokeWidth={1.5}
                  />
                ))}
                {last && lastValue !== undefined && (
                  <text
                    x={last.x + 8}
                    y={last.y}
                    dy="0.32em"
                    className="fill-rd-ink text-[12px] font-semibold"
                  >
                    {compact.format(lastValue)}
                  </text>
                )}
              </g>
            );
          })}
        </svg>
      )}
    </div>
  );
};
