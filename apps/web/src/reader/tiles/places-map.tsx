import { layoutMap } from "@world-ledger/reader/geometry/map";
import { placeLabels } from "@world-ledger/reader/geometry/map-labels";
import type { PlaceMark } from "@world-ledger/reader/views/blocks";
import { cn } from "@world-ledger/ui/lib/utils";
import { useMemo } from "react";

import { standingFill } from "../marks";
import { useSize } from "./use-size";

// This module carries the world's country outlines, so it loads only with a map (DESIGN.md
// §11.3): map.tsx imports it lazily.

const MARK_RADIUS = 4.5;
const MAP_PADDING = 48;

/** Places on a quiet basemap, countries with events in them a shade darker. */
export const PlacesMapView = ({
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
            MAP_PADDING
          )
        : null,
    [places, width, height]
  );
  const labels = useMemo(
    () =>
      layout
        ? placeLabels(
            places.map((p) => p.label),
            layout.points,
            width,
            maxLabels
          )
        : [],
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
                  place.standing === "disputed" || place.standing === "doubtful"
                    ? standingFill[place.standing]
                    : "var(--rd-ink)"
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
