import {
  Inter_400Regular,
  Inter_500Medium,
  Inter_600SemiBold,
  Inter_700Bold,
} from "@expo-google-fonts/inter";
import { darkColors, lightColors } from "@world-ledger/ui/tokens/colors";
import type { ColorToken } from "@world-ledger/ui/tokens/colors";
import {
  figureSizes,
  phoneType,
  radii,
  typeScale,
} from "@world-ledger/ui/tokens/scale";
import type { TextStyle } from "react-native";

import { useAppTheme } from "@/contexts/app-theme-context";

// The reader's tokens on native (design.md §9): the same values the web's CSS is generated from, in
// packages/ui, resolved to what React Native takes.

const REM = 16;
const VAR = /^var\(--(?<name>[\w-]+)\)$/u;

export type Colors = Record<ColorToken, string>;

// A token may name another ("var(--rd-ink-3)"); native styles need the value itself.
const resolve = (palette: Record<ColorToken, string>): Colors => {
  const out = { ...palette };
  for (const key of Object.keys(out) as ColorToken[]) {
    const name = VAR.exec(out[key])?.groups?.name as ColorToken | undefined;
    if (name && name in palette) {
      out[key] = palette[name];
    }
  }
  return out;
};

const LIGHT = resolve(lightColors);
const DARK = resolve(darkColors);

export const useColors = (): Colors => {
  const { isDark } = useAppTheme();
  return isDark ? DARK : LIGHT;
};

export const fonts = {
  Inter_400Regular,
  Inter_500Medium,
  Inter_600SemiBold,
  Inter_700Bold,
};

// Inter's static cuts stand in for its weight axis.
const familyOf = (weight: number): string => {
  if (weight >= 700) {
    return "Inter_700Bold";
  }
  if (weight >= 600) {
    return "Inter_600SemiBold";
  }
  if (weight >= 500) {
    return "Inter_500Medium";
  }
  return "Inter_400Regular";
};

const UNITS = /(?:rem|px|em)$/u;
const numberOf = (value: string): number => Number(value.replace(UNITS, ""));

const px = (value: string): number =>
  value.endsWith("rem") ? numberOf(value) * REM : numberOf(value);

export type TypeName =
  | "display"
  | "title-1"
  | "sheet-title"
  | "title-2"
  | "title-3"
  | "headline"
  | "lede"
  | "body"
  | "callout"
  | "footnote"
  | "label";

const styleOf = (name: TypeName): TextStyle => {
  const key = `rd-${name}`;
  const base = typeScale[key];
  if (!base) {
    throw new Error(`No type style ${key}`);
  }
  // A phone is the native app's only size: the largest titles take their phone step.
  const size = px(phoneType[key]?.size ?? base.size);
  return {
    fontFamily: familyOf(base.weight),
    fontSize: size,
    lineHeight: Math.round(size * base.line),
    letterSpacing: numberOf(base.tracking) * size,
  };
};

export const type: Record<TypeName, TextStyle> = {
  display: styleOf("display"),
  "title-1": styleOf("title-1"),
  "sheet-title": styleOf("sheet-title"),
  "title-2": styleOf("title-2"),
  "title-3": styleOf("title-3"),
  headline: styleOf("headline"),
  lede: styleOf("lede"),
  body: styleOf("body"),
  callout: styleOf("callout"),
  footnote: styleOf("footnote"),
  label: styleOf("label"),
};

export type FigureSize = keyof typeof figureSizes;

/** Headline numbers: bold and tabular. */
export const figure = (size: FigureSize): TextStyle => {
  const value = px(figureSizes[size]);
  return {
    fontFamily: "Inter_700Bold",
    fontSize: value,
    lineHeight: Math.round(value * 1.05),
    letterSpacing: -0.03 * value,
    fontVariant: ["tabular-nums"],
  };
};

export const radius = {
  tile: px(radii["rd-tile"]),
  sheet: px(radii["rd-sheet"]),
  peek: px(radii["rd-peek"]),
  panel: px(radii["rd-panel"]),
  mark: px(radii["rd-mark"]),
} as const;

/** The phone gutter and the gap between tiles (design.md §5.1). */
export const GUTTER = 16;
export const TILE_GAP = 12;
/** The least a finger can hit (design.md §9). */
export const TOUCH = 44;
