import type { Point } from "./graph";

// Place names on a map (design.md §7.2): placed in the editor's order of importance, to the right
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

// Dots nearer than this mark one spot: a city and the tower in it are drawn as one dot.
const SAME_SPOT = 3;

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
    // A dot on the same spot is this place's own: on 9 Dec Riyadh, the Kingdom Tower and the
    // Faisaliah Tower each blocked the others' names, and the story's city went unnamed.
    const others = dots.filter((_, j) => {
      const q = points[j];
      return (
        j !== i &&
        q !== undefined &&
        Math.hypot(q.x - point.x, q.y - point.y) > SAME_SPOT
      );
    });
    const w = name.length * CHAR_WIDTH;
    const boxAt = (right: boolean): Rect => {
      const x0 = right ? point.x + LABEL_GAP : point.x - LABEL_GAP - w;
      return {
        x0: x0 - PAD,
        x1: x0 + w + PAD,
        y0: point.y - LABEL_HEIGHT / 2 - 1,
        y1: point.y + LABEL_HEIGHT / 2 + 1,
      };
    };
    const fits = (right: boolean) => {
      const box = boxAt(right);
      return (
        box.x0 >= EDGE - PAD &&
        box.x1 <= width - EDGE + PAD &&
        !placed.some((b) => overlaps(b, box)) &&
        !others.some((d) => overlaps(d, box))
      );
    };
    // Right of the dot where it fits, else left: on 9 Dec Komyshuvakha's name, blocked on the
    // right by Mariupol's dot, was left off though the left was clear.
    const side = [true, false].find(fits);
    if (side === undefined) {
      continue;
    }
    placed.push(boxAt(side));
    labels.push({
      text: name,
      x: side ? point.x + LABEL_GAP : point.x - LABEL_GAP,
      y: point.y,
      anchor: side ? "start" : "end",
    });
  }
  return labels;
};
