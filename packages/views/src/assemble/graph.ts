import { entityLine } from "@world-ledger/domain/entity-kinds";

import { settleGraph } from "../geometry/graph";
import type { GraphView } from "../views/entity";
import { entityChip } from "./claims";
import type { LedgerIndex } from "./ledger-index";
import { relationViews } from "./relations";

export const MAX_DEPTH = 3;

/** The entities within `depth` steps of the centre along the given relations. */
export const reachOf = (
  center: string,
  depth: number,
  edges: readonly { subject: { id: string }; object: { id: string } }[]
): Set<string> => {
  const reached = new Set([center]);
  let frontier = new Set([center]);
  for (let step = 0; step < depth && frontier.size > 0; step += 1) {
    const next = new Set<string>();
    for (const r of edges) {
      if (frontier.has(r.subject.id) && !reached.has(r.object.id)) {
        next.add(r.object.id);
      }
      if (frontier.has(r.object.id) && !reached.has(r.subject.id)) {
        next.add(r.subject.id);
      }
    }
    for (const id of next) {
      reached.add(id);
    }
    frontier = next;
  }
  return reached;
};

/** Each entity's number of relations among the given edges. */
export const degreesOf = (
  edges: readonly { subject: { id: string }; object: { id: string } }[]
): Map<string, number> => {
  const degree = new Map<string, number>();
  for (const r of edges) {
    degree.set(r.subject.id, (degree.get(r.subject.id) ?? 0) + 1);
    degree.set(r.object.id, (degree.get(r.object.id) ?? 0) + 1);
  }
  return degree;
};

/** The web of relations around an entity, out to `depth` steps. */
export const graphView = (
  ix: LedgerIndex,
  center: string,
  depth: number
): GraphView | null => {
  const entity = ix.entities.get(center);
  if (!entity) {
    return null;
  }
  const steps = Math.max(1, Math.min(MAX_DEPTH, depth));
  const all = relationViews(ix);
  const reached = reachOf(center, steps, all);
  const edges = all.filter(
    (r) => reached.has(r.subject.id) && reached.has(r.object.id)
  );
  const degree = degreesOf(edges);
  const nodes = [...reached].flatMap((id) => {
    const node = ix.entities.get(id);
    return node ? [{ ...entityChip(node), degree: degree.get(id) ?? 0 }] : [];
  });
  const settled = settleGraph(
    nodes.map((n) => n.id),
    edges.map((e) => ({ source: e.subject.id, target: e.object.id })),
    center
  );
  return {
    center: {
      ...entityChip(entity),
      line: entityLine(entity),
    },
    depth: steps,
    nodes,
    edges,
    // Whole units are finer than a screen needs, and keep the view small.
    positions: Object.fromEntries(
      [...settled].map(([id, p]) => [
        id,
        { x: Math.round(p.x), y: Math.round(p.y) },
      ])
    ),
  };
};
