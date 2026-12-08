import {
  forceCollide,
  forceLink,
  forceManyBody,
  forceSimulation,
  forceX,
  forceY,
} from "d3-force";
import type { SimulationLinkDatum, SimulationNodeDatum } from "d3-force";

interface Node extends SimulationNodeDatum {
  id: string;
}

export interface GraphInsets {
  top: number;
  right: number;
  bottom: number;
  left: number;
}

const DEFAULT_INSETS: GraphInsets = {
  top: 48,
  right: 64,
  bottom: 48,
  left: 64,
};
const TICKS = 360;
const UNIT = 100;
// A wide box stretches the layout sideways, but never so far that it stops reading as a web.
const MAX_STRETCH = 1.8;
// A small web keeps its natural spacing rather than flying to the corners of a large box.
const MAX_SCALE = 1.6;

export interface Point {
  x: number;
  y: number;
}

/**
 * Where a relation graph's entities settle, in the simulation's own units: the same input always
 * lands the same way, so nothing moves on screen. This is the costly part (about 95ms for 60
 * entities on a desktop processor), so the graph explorer's comes from the server with its view.
 */
export const settleGraph = (
  nodeIds: readonly string[],
  edges: readonly { source: string; target: string }[],
  center?: string
): Map<string, Point> => {
  const nodes: Node[] = nodeIds.map((id, i) => {
    // A deterministic start on a spiral; the centre entity sits at the origin.
    const angle = i * 2.399963;
    const radius = id === center ? 0 : UNIT * Math.sqrt(i + 1);
    return { id, x: Math.cos(angle) * radius, y: Math.sin(angle) * radius };
  });
  const known = new Set(nodeIds);
  const links: SimulationLinkDatum<Node>[] = edges
    .filter(
      (e) => known.has(e.source) && known.has(e.target) && e.source !== e.target
    )
    .map((e) => ({ source: e.source, target: e.target }));
  const simulation = forceSimulation(nodes)
    .force(
      "link",
      forceLink<Node, SimulationLinkDatum<Node>>(links)
        .id((n) => n.id)
        .distance(UNIT * 1.3)
    )
    .force("charge", forceManyBody().strength(-UNIT * 9))
    .force("collide", forceCollide(UNIT * 0.62))
    .force("x", forceX(0).strength(0.04))
    .force("y", forceY(0).strength(0.04))
    .stop();
  for (let i = 0; i < TICKS; i += 1) {
    simulation.tick();
  }
  return new Map(nodes.map((n) => [n.id, { x: n.x ?? 0, y: n.y ?? 0 }]));
};

/**
 * Settled positions scaled to fill the box inside the insets, rather than clamped to it, so nodes
 * never pile up along an edge. Only the entities named are fitted: a filtered web fills the box
 * again, each entity where it settled.
 */
export const fitGraph = (
  settled: ReadonlyMap<string, Point>,
  nodeIds: readonly string[],
  width: number,
  height: number,
  insets: GraphInsets = DEFAULT_INSETS
): Map<string, Point> => {
  const nodes = nodeIds.flatMap((id) => {
    const p = settled.get(id);
    return p ? [{ id, ...p }] : [];
  });
  const boxW = Math.max(1, width - insets.left - insets.right);
  const boxH = Math.max(1, height - insets.top - insets.bottom);
  if (nodes.length === 1) {
    return new Map(
      nodes.map((n) => [
        n.id,
        { x: insets.left + boxW / 2, y: insets.top + boxH / 2 },
      ])
    );
  }
  const xs = nodes.map((n) => n.x);
  const ys = nodes.map((n) => n.y);
  const minX = Math.min(...xs);
  const minY = Math.min(...ys);
  const spanX = Math.max(1, Math.max(...xs) - minX);
  const spanY = Math.max(1, Math.max(...ys) - minY);
  const uniform = Math.min(boxW / spanX, boxH / spanY, MAX_SCALE);
  const scaleX = Math.min(
    boxW / spanX,
    uniform * MAX_STRETCH,
    MAX_SCALE * MAX_STRETCH
  );
  const scaleY = Math.min(boxH / spanY, uniform * MAX_STRETCH, MAX_SCALE);
  // Centre whatever room is left over.
  const offsetX = insets.left + (boxW - spanX * scaleX) / 2;
  const offsetY = insets.top + (boxH - spanY * scaleY) / 2;
  return new Map(
    nodes.map((n) => [
      n.id,
      {
        x: offsetX + (n.x - minX) * scaleX,
        y: offsetY + (n.y - minY) * scaleY,
      },
    ])
  );
};

/** Positions for a relation graph, settled and fitted to the box. */
export const layoutGraph = (
  nodeIds: readonly string[],
  edges: readonly { source: string; target: string }[],
  width: number,
  height: number,
  center?: string,
  insets: GraphInsets = DEFAULT_INSETS
): Map<string, Point> =>
  fitGraph(settleGraph(nodeIds, edges, center), nodeIds, width, height, insets);

/** An edge stopped short of the faces at both ends, so an arrowhead sits clear of the face. */
export const trimEdge = (
  from: Point,
  to: Point,
  gap: number
): [Point, Point] => {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const length = Math.hypot(dx, dy) || 1;
  const ux = dx / length;
  const uy = dy / length;
  return [
    { x: from.x + ux * gap, y: from.y + uy * gap },
    { x: to.x - ux * gap, y: to.y - uy * gap },
  ];
};

const LIT = 1;
const RESTING = 0.45;
const STEPPED_BACK = 0.18;

/** A lit edge is solid; while something is in focus, the rest step back (design.md §7.3). */
export const edgeOpacity = (focused: boolean, lit: boolean): number => {
  if (lit) {
    return LIT;
  }
  return focused ? STEPPED_BACK : RESTING;
};

// A face's name in the force layout (design.md §7.3): rd-footnote semibold, at most two lines of
// 8.5rem, 4px from its face.
const NAME_WIDTH = 136;
const NAME_CHAR = 7;
const NAME_LINE = 17;
const NAME_GAP = 4;
const NAME_PAD = 2;

/** Where a face's name sits: below it, else above, right or left, whichever covers nothing. */
export type NameSide = "below" | "above" | "right" | "left";
const SIDES: readonly NameSide[] = ["below", "above", "right", "left"];

interface Box {
  x0: number;
  x1: number;
  y0: number;
  y1: number;
}

const clashes = (a: Box, b: Box) =>
  a.x0 < b.x1 && b.x0 < a.x1 && a.y0 < b.y1 && b.y0 < a.y1;

const nameBox = (p: Point, face: number, name: string, side: NameSide): Box => {
  const text = name.length * NAME_CHAR;
  const w = Math.min(NAME_WIDTH, text) + NAME_PAD * 2;
  const h = (text > NAME_WIDTH ? 2 : 1) * NAME_LINE;
  const r = face / 2;
  switch (side) {
    case "below": {
      const y0 = p.y + r + NAME_GAP;
      return { x0: p.x - w / 2, x1: p.x + w / 2, y0, y1: y0 + h };
    }
    case "above": {
      const y1 = p.y - r - NAME_GAP;
      return { x0: p.x - w / 2, x1: p.x + w / 2, y0: y1 - h, y1 };
    }
    case "right": {
      const x0 = p.x + r + NAME_GAP;
      return { x0, x1: x0 + w, y0: p.y - h / 2, y1: p.y + h / 2 };
    }
    default: {
      const x1 = p.x - r - NAME_GAP;
      return { x0: x1 - w, x1, y0: p.y - h / 2, y1: p.y + h / 2 };
    }
  }
};

/**
 * Where each face's name goes (design.md §7.3): placed in the order given, most important first,
 * on the first side where it covers no name already placed and no other face, inside the box. A
 * face missing from the result is drawn unnamed; the first face in the order is always named.
 */
export const placeNames = (
  order: readonly { id: string; name: string; face: number }[],
  positions: ReadonlyMap<string, Point>,
  width: number,
  height: number
): Map<string, NameSide> => {
  const faces = new Map<string, Box>();
  for (const n of order) {
    const p = positions.get(n.id);
    if (p) {
      const r = n.face / 2;
      faces.set(n.id, { x0: p.x - r, x1: p.x + r, y0: p.y - r, y1: p.y + r });
    }
  }
  const placed: Box[] = [];
  const sides = new Map<string, NameSide>();
  for (const [i, n] of order.entries()) {
    const p = positions.get(n.id);
    if (!p) {
      continue;
    }
    const fits = (side: NameSide) => {
      const box = nameBox(p, n.face, n.name, side);
      const inside =
        box.x0 >= 0 && box.y0 >= 0 && box.x1 <= width && box.y1 <= height;
      return (
        inside &&
        !placed.some((b) => clashes(b, box)) &&
        ![...faces].some(([id, f]) => id !== n.id && clashes(f, box))
      );
    };
    const side = SIDES.find(fits) ?? (i === 0 ? "below" : undefined);
    if (side) {
      placed.push(nameBox(p, n.face, n.name, side));
      sides.set(n.id, side);
    }
  }
  return sides;
};
