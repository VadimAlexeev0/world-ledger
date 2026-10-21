// Search parameters read without a schema library. Route definitions load with the entry bundle on
// every page, and a schema library there cost 28KB of gzipped JS against a 200KB budget per route
// (DESIGN.md §11.3). A value that doesn't fit is dropped rather than failing the page.

export const optionalInt = (
  value: unknown,
  min: number,
  max = Number.MAX_SAFE_INTEGER
): number | undefined => {
  const n = typeof value === "string" ? Number(value) : value;
  return typeof n === "number" && Number.isInteger(n) && n >= min && n <= max
    ? n
    : undefined;
};

export const optionalText = (
  value: unknown,
  max = Number.POSITIVE_INFINITY
): string | undefined =>
  typeof value === "string" && value.length <= max ? value : undefined;
