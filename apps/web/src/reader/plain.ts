import type { SentenceView } from "@world-ledger/reader/views/base";

/** A sentence as plain text, for places where links can't sit, such as inside a card link. */
export const plainText = (sentence: SentenceView): string =>
  sentence.segments.map((s) => s.text).join("");
