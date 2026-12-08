// The reader's colours (design.md §2.1), one source for the web's CSS and the native theme. Keys
// are the CSS custom properties without their leading dashes. Every text colour reaches 4.5:1 on
// every surface it sits on, hovered tiles included; the tokens test checks it.

export const lightColors = {
  "rd-bg": "#ffffff",
  "rd-tile": "#f5f5f7",
  "rd-tile-hover": "#f0f0f3",
  "rd-inset": "#e8e8ed",
  "rd-ink": "#1d1d1f",
  "rd-ink-2": "#5c5c61",
  "rd-ink-3": "#6c6c71",
  "rd-hair": "rgb(0 0 0 / 8%)",
  "rd-hair-2": "rgb(0 0 0 / 14%)",
  "rd-accent": "#0066cc",
  "rd-accent-soft": "rgb(0 113 227 / 10%)",
  "rd-glass": "rgb(255 255 255 / 78%)",
  "rd-scrim": "rgb(0 0 0 / 20%)",
  "st-established": "#1d1d1f",
  "st-one-bloc": "#1d1d1f",
  "st-disputed": "#f56300",
  "st-disputed-text": "#b64400",
  "st-uncorroborated": "#8e8e93",
  // Not yet judged shares the grey: its dotted shape tells it apart (design.md §3).
  "st-unjudged": "var(--st-uncorroborated)",
  "st-doubtful": "#e30000",
  "st-doubtful-text": "#d70015",
  "rd-land": "#e3e3e8",
  "rd-land-marked": "#d2d6e0",
  "rd-border": "#ffffff",
  "series-a": "#2a78d6",
  "series-b": "#1baf7a",
  "series-c": "var(--rd-ink-3)",
} as const;

export type ColorToken = keyof typeof lightColors;

export const darkColors: Record<ColorToken, string> = {
  "rd-bg": "#000000",
  "rd-tile": "#161618",
  "rd-tile-hover": "#1c1c1f",
  "rd-inset": "#232326",
  "rd-ink": "#f5f5f7",
  "rd-ink-2": "#a1a1a6",
  "rd-ink-3": "#86868b",
  "rd-hair": "rgb(255 255 255 / 10%)",
  "rd-hair-2": "rgb(255 255 255 / 18%)",
  "rd-accent": "#2997ff",
  "rd-accent-soft": "rgb(41 151 255 / 16%)",
  "rd-glass": "rgb(0 0 0 / 72%)",
  "rd-scrim": "rgb(0 0 0 / 50%)",
  "st-established": "#f5f5f7",
  "st-one-bloc": "#f5f5f7",
  "st-disputed": "#ff9f0a",
  "st-disputed-text": "#ffb340",
  "st-uncorroborated": "#98989d",
  "st-unjudged": "var(--st-uncorroborated)",
  "st-doubtful": "#ff453a",
  "st-doubtful-text": "#ff453a",
  "rd-land": "#2a2a2e",
  "rd-land-marked": "#3a3f4b",
  "rd-border": "#161618",
  "series-a": "#3987e5",
  "series-b": "#199e70",
  "series-c": "var(--rd-ink-3)",
};

// One shadow for everything that floats: peeks, sheets, the palette, the glass bar (§2.5).
export const shadows = {
  light:
    "0 0 0 0.5px rgb(0 0 0 / 7%), 0 2px 6px rgb(0 0 0 / 5%), 0 16px 40px rgb(0 0 0 / 12%)",
  dark: "0 0 0 0.5px rgb(255 255 255 / 12%), 0 2px 6px rgb(0 0 0 / 40%), 0 16px 40px rgb(0 0 0 / 60%)",
} as const;

// Text colours and the surfaces they sit on, for the contrast check.
export const textTokens: readonly ColorToken[] = [
  "rd-ink",
  "rd-ink-2",
  "rd-ink-3",
  "rd-accent",
  "st-disputed-text",
  "st-doubtful-text",
];
export const surfaceTokens: readonly ColorToken[] = [
  "rd-bg",
  "rd-tile",
  "rd-tile-hover",
];
