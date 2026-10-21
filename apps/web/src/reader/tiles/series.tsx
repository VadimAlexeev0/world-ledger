import type { TileOf } from "@world-ledger/reader/views/blocks";
import { cn } from "@world-ledger/ui/lib/utils";
import { Suspense, lazy } from "react";

import { TileBody } from "./frame";
import type { TileProps } from "./frame";
import { SERIES_COLOURS } from "./series-colours";

type Content = TileOf<"figures_over_time">;

// The chart and its scales arrive with the first chart, not with the page; until then its space
// stays empty, at the size the tile already holds, so nothing shifts.
const LazySeriesChart = lazy(async () => {
  const { SeriesChartView } = await import("./series-chart");
  return { default: SeriesChartView };
});

/** Lines on one shared axis from zero, labelled directly at their ends. */
export const SeriesChart = (props: {
  content: Content;
  detailed: boolean;
  className?: string;
}) => (
  <Suspense
    fallback={
      <div className={cn("relative min-h-0 flex-1", props.className)} />
    }
  >
    <LazySeriesChart {...props} />
  </Suspense>
);

// One line in a small tile, so the chart keeps its height; each name shortens to fit.
export const SeriesLegend = ({
  content,
  oneLine = false,
}: {
  content: Content;
  oneLine?: boolean;
}) =>
  content.series.length > 1 ? (
    <ul
      className={cn(
        "rd-footnote text-rd-ink-2 flex gap-x-4 gap-y-1",
        oneLine ? "min-w-0 flex-nowrap" : "flex-wrap"
      )}
    >
      {content.series.map((s, i) => (
        <li
          key={s.name}
          className="inline-flex min-w-0 items-center gap-1.5"
          title={oneLine ? s.name : undefined}
        >
          <span
            className="size-2 shrink-0 rounded-full"
            style={{ background: SERIES_COLOURS[i % SERIES_COLOURS.length] }}
          />
          <span className={cn(oneLine && "truncate")}>{s.name}</span>
        </li>
      ))}
    </ul>
  ) : null;

export const SeriesTile = ({
  content,
  size,
  compact: small,
}: TileProps<Content>) => {
  const roomy = size !== "M" && !small;
  return (
    <TileBody title={content.caption}>
      <div className="flex h-full flex-col gap-3">
        <SeriesLegend content={content} oneLine={!roomy} />
        <SeriesChart content={content} detailed={roomy} />
        {roomy && (
          <p className="rd-footnote text-rd-ink-3">{content.measure}</p>
        )}
      </div>
    </TileBody>
  );
};
