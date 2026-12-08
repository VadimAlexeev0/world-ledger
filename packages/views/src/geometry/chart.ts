import { scaleLinear, scaleUtc } from "d3-scale";
import { line } from "d3-shape";

export interface ChartSeriesInput {
  points: { at: number; value: number }[];
}

export interface ChartLayout {
  series: { d: string; points: { x: number; y: number }[] }[];
  xTicks: { x: number; at: number }[];
  yTicks: { y: number; value: number }[];
  plot: { left: number; top: number; right: number; bottom: number };
}

const DAY_MS = 86_400_000;
// Gridlines closer than this crowd their labels into one another.
const MIN_TICK_GAP = 24;
const MAX_Y_TICKS = 4;

export interface ChartMargin {
  top: number;
  right: number;
  bottom: number;
  left: number;
}

const DEFAULT_MARGIN: ChartMargin = {
  top: 16,
  right: 24,
  bottom: 28,
  left: 40,
};

/** One shared y-axis from zero, a UTC time axis, and a 2px line per series. */
export const layoutSeries = (
  input: readonly ChartSeriesInput[],
  width: number,
  height: number,
  margin: ChartMargin = DEFAULT_MARGIN
): ChartLayout => {
  const all = input.flatMap((s) => s.points);
  const ats = all.map((p) => p.at);
  const minAt = Math.min(...ats);
  const maxAt = Math.max(...ats);
  const span = Math.max(maxAt - minAt, DAY_MS * 2);
  const x = scaleUtc()
    .domain([minAt - span * 0.08, maxAt + span * 0.08])
    .range([margin.left, width - margin.right]);
  const yTicks = Math.max(
    1,
    Math.min(
      MAX_Y_TICKS,
      Math.floor((height - margin.top - margin.bottom) / MIN_TICK_GAP)
    )
  );
  const y = scaleLinear()
    .domain([0, Math.max(1, ...all.map((p) => p.value))])
    .nice(yTicks)
    .range([height - margin.bottom, margin.top]);
  const path = line<{ at: number; value: number }>()
    .x((p) => x(p.at))
    .y((p) => y(p.value));
  return {
    series: input.map((s) => ({
      d: s.points.length > 1 ? (path(s.points) ?? "") : "",
      points: s.points.map((p) => ({ x: x(p.at), y: y(p.value) })),
    })),
    xTicks: x
      .ticks(Math.min(6, Math.max(2, Math.round(span / DAY_MS))))
      .map((d) => ({
        x: x(d),
        at: d.getTime(),
      })),
    yTicks: y.ticks(yTicks).map((value) => ({ y: y(value), value })),
    plot: {
      left: margin.left,
      top: margin.top,
      right: width - margin.right,
      bottom: height - margin.bottom,
    },
  };
};
