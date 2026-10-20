import { layoutSeries } from "@world-ledger/reader/geometry/chart";
import type { TileContent } from "@world-ledger/reader/tiles";
import { cn } from "@world-ledger/ui/lib/utils";
import { useMemo } from "react";

import { formatDay } from "../format";
import { TileBody } from "./frame";
import type { TileProps } from "./frame";
import { useSize } from "./use-size";

type Content = Extract<TileContent, { kind: "figures_over_time" }>;

// Fixed order, so a party keeps its colour wherever the story draws it.
export const SERIES_COLOURS = [
  "var(--series-a)",
  "var(--series-b)",
  "var(--series-c)",
];

const compact = new Intl.NumberFormat("en-GB", {
  notation: "compact",
  maximumFractionDigits: 1,
});

/** Lines on one shared axis from zero, labelled directly at their ends. */
export const SeriesChart = ({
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

export const SeriesLegend = ({ content }: { content: Content }) =>
  content.series.length > 1 ? (
    <ul className="rd-footnote text-rd-ink-2 flex flex-wrap gap-x-4 gap-y-1">
      {content.series.map((s, i) => (
        <li key={s.name} className="inline-flex items-center gap-1.5">
          <span
            className="size-2 rounded-full"
            style={{ background: SERIES_COLOURS[i % SERIES_COLOURS.length] }}
          />
          {s.name}
        </li>
      ))}
    </ul>
  ) : null;

export const SeriesTile = ({ content, size }: TileProps<Content>) => (
  <TileBody title={content.caption}>
    <div className="flex h-full flex-col gap-3">
      <SeriesLegend content={content} />
      <SeriesChart content={content} detailed={size !== "M"} />
      {size !== "M" && (
        <p className="rd-footnote text-rd-ink-3">{content.measure}</p>
      )}
    </div>
  </TileBody>
);
