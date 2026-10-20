import { layoutMap } from "@world-ledger/reader/geometry/map";
import type { TileContent } from "@world-ledger/reader/tiles";
import type { PlaceMark } from "@world-ledger/reader/views";
import { cn } from "@world-ledger/ui/lib/utils";
import { useMemo } from "react";

import { standingFill } from "../marks";
import { TileTitle } from "./frame";
import type { TileProps } from "./frame";
import { useSize } from "./use-size";

type Content = Extract<TileContent, { kind: "map" }>;

const LABEL_HEIGHT = 15;
const CHAR_WIDTH = 6.6;
const MARK_RADIUS = 4.5;
const LABEL_GAP = 8;

interface Label {
  text: string;
  x: number;
  y: number;
  anchor: "start" | "end";
}

// Labels in the editor's order of importance; one that would overlap a placed label is left off.
const placeLabels = (
  places: readonly PlaceMark[],
  points: readonly { x: number; y: number }[],
  width: number,
  max: number
): Label[] => {
  // Every other place's dot is an obstacle too, so no label covers it.
  const dots = points.map((p) => ({
    x0: p.x - 6,
    x1: p.x + 6,
    y0: p.y - 6,
    y1: p.y + 6,
  }));
  const placed: { x0: number; x1: number; y0: number; y1: number }[] = [];
  const labels: Label[] = [];
  for (const [i, place] of places.entries()) {
    const point = points[i];
    if (!point || labels.length >= max) {
      continue;
    }
    const w = place.label.length * CHAR_WIDTH;
    const right = point.x + LABEL_GAP + w < width - 12;
    const x0 = right ? point.x + LABEL_GAP : point.x - LABEL_GAP - w;
    const box = {
      x0: x0 - 3,
      x1: x0 + w + 3,
      y0: point.y - LABEL_HEIGHT / 2 - 1,
      y1: point.y + LABEL_HEIGHT / 2 + 1,
    };
    const overlaps = (b: typeof box) =>
      b.x0 < box.x1 && box.x0 < b.x1 && b.y0 < box.y1 && box.y0 < b.y1;
    const clash =
      placed.some(overlaps) || dots.some((d, j) => j !== i && overlaps(d));
    if (!clash) {
      placed.push(box);
      labels.push({
        text: place.label,
        x: right ? point.x + LABEL_GAP : point.x - LABEL_GAP,
        y: point.y,
        anchor: right ? "start" : "end",
      });
    }
  }
  return labels;
};

/** Places on a quiet basemap, countries with events in them a shade darker. */
export const PlacesMap = ({
  places,
  maxLabels,
  className,
}: {
  places: readonly PlaceMark[];
  maxLabels: number;
  className?: string;
}) => {
  const [ref, { width, height }] = useSize<HTMLDivElement>();
  const layout = useMemo(
    () =>
      width > 0 && height > 0 && places.length > 0
        ? layoutMap(
            places.map((p) => p.coords),
            width,
            height,
            48
          )
        : null,
    [places, width, height]
  );
  const labels = useMemo(
    () => (layout ? placeLabels(places, layout.points, width, maxLabels) : []),
    [layout, places, width, maxLabels]
  );
  return (
    <div ref={ref} className={cn("absolute inset-0", className)}>
      {layout && (
        <svg
          width={width}
          height={height}
          className="absolute inset-0"
          aria-hidden="true"
        >
          {layout.countries.map((c) => (
            <path
              key={c.id}
              d={c.d}
              fill={c.marked ? "var(--rd-land-marked)" : "var(--rd-land)"}
              stroke="var(--rd-border)"
              strokeWidth={0.8}
              strokeLinejoin="round"
            />
          ))}
          {layout.points.map((p, i) => {
            const place = places[i];
            return place ? (
              <circle
                key={place.entityId}
                cx={p.x}
                cy={p.y}
                r={MARK_RADIUS}
                fill={
                  place.standing === "established"
                    ? "var(--rd-ink)"
                    : standingFill[place.standing]
                }
                stroke="var(--rd-tile)"
                strokeWidth={2}
              />
            ) : null;
          })}
          {labels.map((l) => (
            <text
              key={l.text}
              x={l.x}
              y={l.y}
              dy="0.34em"
              textAnchor={l.anchor}
              className="rd-halo fill-rd-ink text-[12px] font-semibold tracking-[-0.01em]"
            >
              {l.text}
            </text>
          ))}
        </svg>
      )}
    </div>
  );
};

export const MapTile = ({ content, size }: TileProps<Content>) => (
  <div className="relative h-full">
    <PlacesMap places={content.places} maxLabels={size === "M" ? 3 : 8} />
    <div className="pointer-events-none absolute inset-x-0 top-0 h-16 bg-gradient-to-b from-[var(--rd-tile)] to-transparent" />
    <TileTitle className="absolute top-4 left-5">{content.caption}</TileTitle>
  </div>
);
