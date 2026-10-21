import { readFileSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

import {
  darkColors,
  lightColors,
  surfaceTokens,
  textTokens,
} from "../src/tokens/colors";
import { tokensCss } from "../src/tokens/css";

const TEXT_CONTRAST = 4.5;
const HEX = /^#(?<hex>[0-9a-f]{6})$/iu;
const SPACE = /\s+/gu;

const words = (css: string): string => css.replaceAll(SPACE, " ").trim();

// WCAG relative luminance of a #rrggbb colour.
const luminance = (colour: string): number => {
  const hex = HEX.exec(colour)?.groups?.hex;
  if (!hex) {
    throw new Error(`Not a #rrggbb colour: ${colour}`);
  }
  const [r = 0, g = 0, b = 0] = [0, 2, 4].map((i) => {
    const c = Number.parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};

const contrast = (a: string, b: string): number => {
  const [hi, lo] = [luminance(a), luminance(b)].toSorted((x, y) => y - x);
  return ((hi ?? 0) + 0.05) / ((lo ?? 0) + 0.05);
};

describe("tokens", () => {
  it("tokens.css is generated from the TypeScript", () => {
    const file = path.join(
      import.meta.dirname,
      "..",
      "src",
      "tokens",
      "tokens.css"
    );
    // The formatter may wrap long values, so the two are compared word for word.
    expect(words(readFileSync(file, "utf-8"))).toBe(words(tokensCss()));
  });

  for (const [theme, colours] of [
    ["light", lightColors],
    ["dark", darkColors],
  ] as const) {
    it(`every text colour reaches 4.5:1 on every surface in ${theme}`, () => {
      for (const text of textTokens) {
        for (const surface of surfaceTokens) {
          expect(
            contrast(colours[text], colours[surface]),
            `${text} on ${surface}`
          ).toBeGreaterThanOrEqual(TEXT_CONTRAST);
        }
      }
    });
  }
});
