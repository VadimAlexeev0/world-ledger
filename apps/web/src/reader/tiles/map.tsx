import type { PlaceMark, TileOf } from "@world-ledger/reader/views/blocks";
import { Suspense, lazy } from "react";

import { TileTitle } from "./frame";
import type { TileProps } from "./frame";

// The basemap and its country outlines arrive with the first map, not with the page.
const LazyPlacesMap = lazy(async () => {
  const { PlacesMapView } = await import("./places-map");
  return { default: PlacesMapView };
});

const MEDIUM_LABELS = 3;
const LARGE_LABELS = 8;

/** Places on a quiet basemap; until the basemap loads, the tile's own surface. */
export const PlacesMap = (props: {
  places: readonly PlaceMark[];
  maxLabels: number;
  className?: string;
}) => (
  <Suspense fallback={null}>
    <LazyPlacesMap {...props} />
  </Suspense>
);

export const MapTile = ({
  content,
  size,
  compact,
}: TileProps<TileOf<"map">>) => (
  <div className="relative h-full">
    <PlacesMap
      places={content.places}
      maxLabels={size === "M" || compact ? MEDIUM_LABELS : LARGE_LABELS}
    />
    <div className="pointer-events-none absolute inset-x-0 top-0 h-16 bg-gradient-to-b from-[var(--rd-tile)] to-transparent" />
    <TileTitle className="absolute top-4 left-5">{content.caption}</TileTitle>
  </div>
);
