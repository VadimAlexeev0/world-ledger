import { darkColors, lightColors, shadows } from "./colors";
import type { ColorToken } from "./colors";
import {
  breakpoints,
  figureSizes,
  layout,
  motion,
  phoneType,
  radii,
  typeScale,
} from "./scale";

// The tokens as the CSS the web reader imports (tokens.css): custom properties scoped to .reader,
// redefined for dark mode, mapped into Tailwind's theme, and the rd-* type utilities. The file is
// generated from the TypeScript, so web and native read the same values (design.md §9).

const HEADER =
  "/* Generated from packages/ui/src/tokens by `pnpm --filter @world-ledger/ui tokens`.\n   Edit the TypeScript, not this file. */";

const declarations = (vars: Record<string, string>, indent = "  "): string =>
  Object.entries(vars)
    .map(([name, value]) => `${indent}--${name}: ${value};`)
    .join("\n");

const block = (selector: string, body: string): string =>
  `${selector} {\n${body}\n}`;

const colorTokens = Object.keys(lightColors).filter(
  (k): k is ColorToken => k in lightColors
);

const kebab = (name: string) =>
  name.replaceAll(/[A-Z]/gu, (c) => `-${c.toLowerCase()}`);

const layoutVars = (): Record<string, string> => ({
  "rd-shadow": shadows.light,
  "rd-ease": motion.ease,
  ...Object.fromEntries(
    Object.entries(layout).map(([k, v]) => [`rd-${kebab(k)}`, v])
  ),
  ...Object.fromEntries(
    Object.entries(radii).map(([k, v]) => [
      `${k.replace("rd-", "rd-radius-")}`,
      v,
    ])
  ),
  // Phone first: the narrower gutter and the square tile rows of a 2-column grid.
  "rd-page-gutter": layout.gutterPhone,
});

const typeUtility = (name: string): string => {
  const style = typeScale[name];
  if (!style) {
    return "";
  }
  const phone = phoneType[name];
  const size = phone
    ? `  font-size: ${phone.size};\n  @media (width >= ${breakpoints.tablet}) {\n    font-size: ${style.size};\n  }`
    : `  font-size: ${style.size};`;
  return block(
    `@utility ${name}`,
    [
      size,
      `  line-height: ${style.line};`,
      `  font-weight: ${style.weight};`,
      `  letter-spacing: ${style.tracking};`,
    ].join("\n")
  );
};

/** The whole of tokens.css. */
export const tokensCss = (): string =>
  `${[
    HEADER,
    block(
      "@theme",
      declarations(
        Object.fromEntries(
          Object.entries(breakpoints).map(([k, v]) => [`breakpoint-${k}`, v])
        )
      )
    ),
    block(".reader", declarations({ ...lightColors, ...layoutVars() })),
    block(
      `@media (width >= ${breakpoints.tablet})`,
      block(
        "  .reader",
        declarations({ "rd-page-gutter": layout.gutter }, "    ")
      ).replace(/\n\}$/u, "\n  }")
    ),
    block(
      ".dark .reader",
      declarations({ ...darkColors, "rd-shadow": shadows.dark })
    ),
    block(
      "@theme inline",
      declarations({
        ...Object.fromEntries(
          colorTokens.map((k) => [`color-${k}`, `var(--${k})`])
        ),
        ...Object.fromEntries(
          Object.keys(radii).map((k) => [
            `radius-${k}`,
            `var(--${k.replace("rd-", "rd-radius-")})`,
          ])
        ),
        ...Object.fromEntries(
          Object.entries(figureSizes).map(([k, v]) => [`text-${k}`, v])
        ),
      })
    ),
    ...Object.keys(typeScale).map(typeUtility),
    block(
      "@utility rd-figure",
      [
        "  font-weight: 700;",
        "  letter-spacing: -0.035em;",
        "  font-variant-numeric: tabular-nums;",
        "  line-height: 1;",
      ].join("\n")
    ),
  ].join("\n\n")}\n`;
