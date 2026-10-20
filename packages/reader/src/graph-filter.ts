import { degreesOf, reachOf } from "./assemble/graph";
import type { Standing } from "./standing";
import type { RelationView } from "./views/base";
import type { GraphView } from "./views/entity";

// What the graph explorer's filters keep: standings, relation types, and the relations in force on
// one date (AGENT-LOOP-PLAN.md §3.7). Pure, so the explorer filters as the reader drags, with no
// round trip.

const PARTIAL_DATE =
  /^(?<year>-?\d{1,4})(?:-(?<month>\d{2})(?:-(?<day>\d{2}))?)?$/u;

/**
 * A date as reports give it ("2015", "2026-10", "2026-10-17") as the first or last moment it
 * covers, in epoch milliseconds; null when there is no date or it can't be read.
 */
export const dateBound = (
  value: string | null,
  bound: "start" | "end"
): number | null => {
  const groups = value ? PARTIAL_DATE.exec(value.trim())?.groups : undefined;
  if (!groups?.year) {
    return null;
  }
  const year = Number(groups.year);
  const month = groups.month ? Number(groups.month) - 1 : null;
  const day = groups.day ? Number(groups.day) : null;
  if (bound === "start") {
    return Date.UTC(year, month ?? 0, day ?? 1);
  }
  if (day !== null && month !== null) {
    return Date.UTC(year, month, day + 1) - 1;
  }
  if (month !== null) {
    return Date.UTC(year, month + 1, 1) - 1;
  }
  return Date.UTC(year + 1, 0, 1) - 1;
};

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
