// Where a peek card lands (design.md §4.2): aligned so its text lines up with the trigger's, below
// the trigger by preference, else above, on whichever side has room. A card taller than its side
// is cut to the room it has (and fades out at its foot) rather than covering what it describes.

export interface Box {
  top: number;
  bottom: number;
  left: number;
}

export interface PeekPlacement {
  top: number;
  left: number;
  maxHeight: number;
  // Where the card grows from as it opens.
  origin: "top left" | "bottom left";
}

export interface PeekMetrics {
  width: number;
  // The card's padding: its text lines up with the trigger's when the card hangs this far left.
  pad: number;
  // Kept clear at the viewport's edges, and between card and trigger.
  edge: number;
  gap: number;
}

export const PEEK_METRICS: PeekMetrics = {
  width: 360,
  pad: 20,
  edge: 12,
  gap: 8,
};

export const placePeek = (
  trigger: Box,
  height: number,
  viewport: { width: number; height: number },
  { width, pad, edge, gap }: PeekMetrics = PEEK_METRICS
): PeekPlacement => {
  const left = Math.max(
    edge,
    Math.min(trigger.left - pad, viewport.width - width - edge)
  );
  const roomBelow = viewport.height - edge - (trigger.bottom + gap);
  const roomAbove = trigger.top - gap - edge;
  if (height <= roomBelow || roomBelow >= roomAbove) {
    return {
      top: trigger.bottom + gap,
      left,
      maxHeight: roomBelow,
      origin: "top left",
    };
  }
  const shown = Math.min(height, roomAbove);
  return {
    top: trigger.top - gap - shown,
    left,
    maxHeight: roomAbove,
    origin: "bottom left",
  };
};

export interface Rect {
  top: number;
  right: number;
  bottom: number;
  left: number;
}

/**
 * Whether a point falls on any of an element's boxes. A name that wraps has one box per line, so a
 * second tap on its second line counts as a tap on the name.
 */
export const hitsAny = (
  boxes: Iterable<Rect>,
  x: number,
  y: number
): boolean => {
  for (const box of boxes) {
    if (x >= box.left && x <= box.right && y >= box.top && y <= box.bottom) {
      return true;
    }
  }
  return false;
};
