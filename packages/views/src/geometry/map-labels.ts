import type { Point } from "./graph";

// Place names on a map (DESIGN.md §7.2): placed in the editor's order of importance, to the right
// of a dot where they fit, else to its left; a label that would cover another label or another
// place's dot is left off.

export interface MapLabel {
  text: string;
  x: number;
  y: number;
  anchor: "start" | "end";
}

interface Rect {
  x0: number;
  x1: number;
  y0: number;
  y1: number;
}

const LABEL_HEIGHT = 15;
// Inter's average advance at 12px semibold.
const CHAR_WIDTH = 6.6;
const LABEL_GAP = 8;
const DOT_CLEARANCE = 6;
const EDGE = 12;
const PAD = 3;

const overlaps = (a: Rect, b: Rect) =>
  a.x0 < b.x1 && b.x0 < a.x1 && a.y0 < b.y1 && b.y0 < a.y1;

export const placeLabels = (
  names: readonly string[],
  points: readonly Point[],
  width: number,
  max: number
): MapLabel[] => {
  // Every place's dot is an obstacle, so no label covers it.
  const dots: Rect[] = points.map((p) => ({
    x0: p.x - DOT_CLEARANCE,
    x1: p.x + DOT_CLEARANCE,
    y0: p.y - DOT_CLEARANCE,
    y1: p.y + DOT_CLEARANCE,
  }));
  const placed: Rect[] = [];
  const labels: MapLabel[] = [];
  for (const [i, name] of names.entries()) {
    const point = points[i];
    if (!point || labels.length >= max) {
      continue;
    }
    const w = name.length * CHAR_WIDTH;
    const right = point.x + LABEL_GAP + w < width - EDGE;
    const x0 = right ? point.x + LABEL_GAP : point.x - LABEL_GAP - w;
    const box: Rect = {
      x0: x0 - PAD,
      x1: x0 + w + PAD,
      y0: point.y - LABEL_HEIGHT / 2 - 1,
      y1: point.y + LABEL_HEIGHT / 2 + 1,
    };
    const clash =
      placed.some((b) => overlaps(b, box)) ||
      dots.some((d, j) => j !== i && overlaps(d, box));
    if (!clash) {
      placed.push(box);
      labels.push({
        text: name,
        x: right ? point.x + LABEL_GAP : point.x - LABEL_GAP,
        y: point.y,
        anchor: right ? "start" : "end",
      });
    }
  }
  return labels;
};
