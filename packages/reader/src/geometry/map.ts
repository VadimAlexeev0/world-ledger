import { geoContains, geoMercator, geoPath } from "d3-geo";
import type { Feature, FeatureCollection, Geometry } from "geojson";
import { feature } from "topojson-client";
import type { GeometryCollection, Topology } from "topojson-specification";
import countries50 from "world-atlas/countries-50m.json";

// Country outlines at 1:50m, enough for the regional maps a story needs.
const topology = countries50 as unknown as Topology<{
  countries: GeometryCollection;
}>;

const world = feature(
  topology,
  topology.objects.countries
) as FeatureCollection<Geometry, { name: string }>;

export interface MapPoint {
  x: number;
  y: number;
}

export interface MapLayout {
  countries: { id: string; name: string; d: string; marked: boolean }[];
  points: MapPoint[];
}

// Degrees around the places at the least, so one place still shows its region.
const MIN_SPAN = 9;

/** A Mercator view fitted to the places, with every country outline in view drawn as a path. */
export const layoutMap = (
  places: readonly [number, number][],
  width: number,
  height: number,
  padding = 28
): MapLayout => {
  const lons = places.map((p) => p[0]);
  const lats = places.map((p) => p[1]);
  const midLon = (Math.min(...lons) + Math.max(...lons)) / 2;
  const midLat = (Math.min(...lats) + Math.max(...lats)) / 2;
  const halfLon =
    Math.max(MIN_SPAN, Math.max(...lons) - Math.min(...lons)) / 2 + 1.5;
  const halfLat =
    Math.max(MIN_SPAN * 0.6, Math.max(...lats) - Math.min(...lats)) / 2 + 1.5;
  const frame: Feature = {
    type: "Feature",
    properties: {},
    geometry: {
      type: "MultiPoint",
      coordinates: [
        [midLon - halfLon, midLat - halfLat],
        [midLon + halfLon, midLat + halfLat],
      ],
    },
  };
  const projection = geoMercator().fitExtent(
    [
      [padding, padding],
      [width - padding, height - padding],
    ],
    frame
  );
  const path = geoPath(projection);
  const inView = (f: Feature) => {
    const [[x0, y0], [x1, y1]] = path.bounds(f);
    return x1 >= 0 && x0 <= width && y1 >= 0 && y0 <= height;
  };
  return {
    countries: world.features.filter(inView).map((f, i) => ({
      // A few outlines have no ISO code; their place in the list keeps them apart from those that do.
      id: f.id === undefined ? `unnumbered-${i}` : String(f.id),
      name: f.properties?.name ?? "",
      d: path(f) ?? "",
      marked: places.some((p) => geoContains(f, p)),
    })),
    points: places.map((p) => {
      const [x = 0, y = 0] = projection(p) ?? [];
      return { x, y };
    }),
  };
};
