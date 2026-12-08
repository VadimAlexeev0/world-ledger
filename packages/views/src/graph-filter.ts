import { degreesOf, reachOf } from "./assemble/graph";
import { dateBound } from "./format";
import type { Standing } from "./standing";
import type { RelationView } from "./views/base";
import type { GraphView } from "./views/entity";

export { dateBound } from "./format";

// What the graph explorer's filters keep: standings, relation types, and the relations in force on
// one date (product.md §3.7). Pure, so the explorer filters as the reader drags, with no
// round trip.

/** Whether a relation held at a moment; an undated start or end is open. */
export const activeAt = (
  relation: Pick<RelationView, "validFrom" | "validTo">,
  at: number
): boolean => {
  const from = dateBound(relation.validFrom, "start");
  const to = dateBound(relation.validTo, "end");
  return (from === null || from <= at) && (to === null || at <= to);
};

/** The span the graph's dated relations cover, from the earliest start to `now`. */
export const timeSpanOf = (
  edges: readonly RelationView[],
  now: number
): { start: number; end: number } | null => {
  const starts = edges.flatMap((e) => {
    const from = dateBound(e.validFrom, "start");
    return from === null ? [] : [from];
  });
  if (starts.length === 0) {
    return null;
  }
  const start = Math.min(...starts);
  return start < now ? { start, end: now } : null;
};

/** The relation types present, most common first. */
export const relationTypesIn = (
  edges: readonly RelationView[]
): { type: string; count: number }[] => {
  const counts = new Map<string, number>();
  for (const e of edges) {
    counts.set(e.type, (counts.get(e.type) ?? 0) + 1);
  }
  return [...counts]
    .map(([type, count]) => ({ type, count }))
    .toSorted((a, b) => b.count - a.count || a.type.localeCompare(b.type));
};

export interface GraphFilters {
  standings: ReadonlySet<Standing>;
  // Null keeps every type.
  types: ReadonlySet<string> | null;
  // Null keeps every relation, whenever it held.
  at: number | null;
}

/**
 * The graph with only the relations the filters keep, and only the entities still within reach of
 * the centre along them.
 */
export const filterGraph = (
  view: GraphView,
  filters: GraphFilters
): GraphView => {
  const { at, types } = filters;
  const kept = view.edges.filter(
    (e) =>
      filters.standings.has(e.standing) &&
      (types === null || types.has(e.type)) &&
      (at === null || activeAt(e, at))
  );
  const reached = reachOf(view.center.id, view.depth, kept);
  const edges = kept.filter(
    (e) => reached.has(e.subject.id) && reached.has(e.object.id)
  );
  const degree = degreesOf(edges);
  return {
    ...view,
    nodes: view.nodes
      .filter((n) => reached.has(n.id))
      .map((n) => ({ ...n, degree: degree.get(n.id) ?? 0 })),
    edges,
  };
};
