import type { SearchKind } from "./views/search";

// What a reader types becomes a safe FTS5 query: words only, each a prefix, all required. FTS5
// syntax in the input (quotes, NEAR, column filters, stars) is never passed through.

const WORD = /[\p{L}\p{N}]+/gu;
const DIGITS = /^\p{N}+$/u;
const MAX_WORDS = 8;
const MIN_QUERY_CHARS = 2;

/** The words of a query a search can use: up to eight, single letters dropped. */
export const queryWords = (query: string): string[] =>
  (query.normalize("NFKC").match(WORD) ?? [])
    .map((w) => w.toLowerCase())
    .filter((w) => w.length > 1 || DIGITS.test(w))
    .slice(0, MAX_WORDS);

/** An FTS5 MATCH expression for a reader's query, or null when it has nothing to search for. */
export const ftsQuery = (query: string): string | null => {
  const words = queryWords(query);
  if (words.join("").length < MIN_QUERY_CHARS) {
    return null;
  }
  return words.map((w) => `"${w}"*`).join(" ");
};

/** Whether a text holds every word of a query, each as the start of a word. */
export const matchesWords = (
  text: string,
  words: readonly string[]
): boolean => {
  const inText = (text.normalize("NFKC").match(WORD) ?? []).map((w) =>
    w.toLowerCase()
  );
  return words.every((w) => inText.some((t) => t.startsWith(w)));
};

export interface SearchMatch {
  kind: SearchKind;
  id: string;
}
