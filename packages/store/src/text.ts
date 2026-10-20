import { nameKey } from "@world-ledger/ledger/keys";

// Words for matching text against text: candidate ranking and full-text queries.

const STOP = new Set(
  "a an and are as at be been but by for from had has have he her his in into is it its of on or said says she than that the their there they this to was were which while who will with would after before over under about against also more most new not only other some such".split(
    " "
  )
);

const MIN_WORD = 3;
const MAX_QUERY_WORDS = 12;

/** Content words of a text, folded: no case, accents, punctuation or stop words. */
export const contentWords = (text: string): string[] =>
  nameKey(text)
    .split(" ")
    .filter((w) => w.length >= MIN_WORD && !STOP.has(w));

/** How much of `a` appears in `b`, from 0 to 1. */
export const overlap = (
  a: readonly string[],
  b: ReadonlySet<string>
): number => (a.length === 0 ? 0 : a.filter((w) => b.has(w)).length / a.length);

/**
 * An FTS5 query from free text: every content word quoted (so no word is read as syntax), all
 * required or any one enough.
 */
export const ftsQuery = (text: string, mode: "all" | "any"): string | null => {
  const words = [...new Set(contentWords(text))].slice(0, MAX_QUERY_WORDS);
  return words.length > 0
    ? words.map((w) => `"${w}"`).join(mode === "all" ? " " : " OR ")
    : null;
};

const DAY_MS = 86_400_000;

/** A time as a reader would date it, at its precision. */
export const formatTime = (start: number, precision: string): string => {
  const iso = new Date(start).toISOString();
  if (precision === "year") {
    return iso.slice(0, 4);
  }
  if (precision === "month") {
    return iso.slice(0, 7);
  }
  return iso.slice(0, 10);
};

/** How far apart two times are, in words. */
export const apart = (a: number, b: number): string => {
  const days = Math.round(Math.abs(a - b) / DAY_MS);
  if (days === 0) {
    return "same day";
  }
  return days === 1 ? "1 day apart" : `${days} days apart`;
};
