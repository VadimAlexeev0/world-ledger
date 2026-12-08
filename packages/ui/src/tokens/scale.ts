// Type, shape, space, motion and layout for the reader (design.md §2.2–2.6, §5.1). Sizes are
// in rem or px as CSS takes them; the native theme converts.

export interface TypeStyle {
  size: string;
  line: number;
  weight: number;
  tracking: string;
}

// One family, Inter, with optical sizing. Large sizes tighten their tracking.
export const typeScale: Record<string, TypeStyle> = {
  "rd-display": {
    size: "3.25rem",
    line: 1.06,
    weight: 700,
    tracking: "-0.034em",
  },
  "rd-title-1": {
    size: "2.25rem",
    line: 1.1,
    weight: 700,
    tracking: "-0.03em",
  },
  // A sheet's title: the title-1 face at 28px.
  "rd-sheet-title": {
    size: "1.75rem",
    line: 1.12,
    weight: 700,
    tracking: "-0.028em",
  },
  "rd-title-2": {
    size: "1.5rem",
    line: 1.22,
    weight: 650,
    tracking: "-0.022em",
  },
  "rd-title-3": {
    size: "1.25rem",
    line: 1.3,
    weight: 600,
    tracking: "-0.016em",
  },
  "rd-headline": {
    size: "1.0625rem",
    line: 1.35,
    weight: 600,
    tracking: "-0.012em",
  },
  "rd-lede": {
    size: "1.3125rem",
    line: 1.48,
    weight: 400,
    tracking: "-0.014em",
  },
  "rd-body": {
    size: "1.0625rem",
    line: 1.6,
    weight: 400,
    tracking: "-0.008em",
  },
  "rd-callout": {
    size: "0.9375rem",
    line: 1.47,
    weight: 400,
    tracking: "-0.006em",
  },
  "rd-footnote": {
    size: "0.8125rem",
    line: 1.38,
    weight: 400,
    tracking: "-0.003em",
  },
  "rd-label": {
    size: "0.8125rem",
    line: 1.25,
    weight: 600,
    tracking: "-0.003em",
  },
};

// On phones the largest titles step down a size, so a headline keeps to a few lines.
export const phoneType: Record<string, Pick<TypeStyle, "size">> = {
  "rd-display": { size: "2.25rem" },
  "rd-title-1": { size: "1.75rem" },
  "rd-sheet-title": { size: "1.375rem" },
  "rd-lede": { size: "1.1875rem" },
};

// Headline numbers, set with `rd-figure` (700, tabular): from a sheet's lead to a calendar leaf.
export const figureSizes = {
  "figure-xl": "3.5rem",
  "figure-l": "3.25rem",
  "figure-m": "2.75rem",
  "figure-s": "2rem",
  "figure-xs": "1.375rem",
} as const;

// Corners (§2.4). An inset element takes its container's radius minus the inset.
export const radii = {
  "rd-tile": "22px",
  "rd-sheet": "28px",
  "rd-palette": "20px",
  "rd-peek": "18px",
  "rd-panel": "16px",
  "rd-mark": "14px",
} as const;

// Motion (§2.6): short, quiet, and only in answer to the hand.
export const motion = {
  ease: "cubic-bezier(0.23, 1, 0.32, 1)",
  hoverMs: 150,
  pressMs: 160,
  markMs: 220,
  peekMs: 150,
  sheetMs: 200,
  sheetRiseMs: 240,
} as const;

// Layout constants (§2.3, §5.1).
export const layout = {
  contentMax: "70rem",
  textColumn: "42.5rem",
  gutter: "1.5rem",
  gutterPhone: "1rem",
  tileGap: "1rem",
  tileRow: "15rem",
  tileRowTablet: "13rem",
  sheetWidth: "56rem",
  peekWidth: "360px",
  paletteWidth: "38rem",
  navHeight: "3rem",
  graphPanel: "22rem",
  // On a phone the graph's panel is a sheet along the bottom, at most this tall; the web is above.
  graphSheet: "44svh",
} as const;

// Phone below 720px, tablet to 1119px, desktop from 1120px.
export const breakpoints = { tablet: "45rem", desktop: "70rem" } as const;
