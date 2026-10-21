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

/**
 * Positions for a relation graph, settled before drawing: the same input always lands the same
 * way, so nothing moves on screen. The settled layout is then scaled to fill the box inside the
 * insets, rather than clamped to it, so nodes never pile up along an edge.
 */
export const layoutGraph = (
  nodeIds: readonly string[],
  edges: readonly { source: string; target: string }[],
  width: number,
  height: number,
  center?: string,
  insets: GraphInsets = DEFAULT_INSETS
): Map<string, { x: number; y: number }> => {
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
  const xs = nodes.map((n) => n.x ?? 0);
  const ys = nodes.map((n) => n.y ?? 0);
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
        x: offsetX + ((n.x ?? 0) - minX) * scaleX,
        y: offsetY + ((n.y ?? 0) - minY) * scaleY,
      },
    ])
  );
};

export interface Point {
  x: number;
  y: number;
}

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

/** A lit edge is solid; while something is in focus, the rest step back (DESIGN.md §7.3). */
export const edgeOpacity = (focused: boolean, lit: boolean): number => {
  if (lit) {
    return LIT;
  }
  return focused ? STEPPED_BACK : RESTING;
};
