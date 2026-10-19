// Verbatim span verification. Models may normalize typography while quoting, so both
// sides are normalized identically; the stored span is always cut from the original text.
// A long quote with a slip or two is matched to the one passage it copies.

const SINGLE_QUOTES = /[‘’‚‛′`´]/u;
const DOUBLE_QUOTES = /[“”„‟″«»「」]/u;
const DASHES = /[‐-―−]/u;
const INVISIBLE = /[­​-‍⁠﻿]/u;
const WHITESPACE = /\s/u;

export const MIN_SPAN_CHARS = 12;

interface NormalizedText {
  text: string;
  // Original index of each normalized character.
  origin: number[];
}

const normalizeChar = (char: string): string => {
  if (INVISIBLE.test(char)) {
    return "";
  }
  if (SINGLE_QUOTES.test(char)) {
    return "'";
  }
  if (DOUBLE_QUOTES.test(char)) {
    return '"';
  }
  if (DASHES.test(char)) {
    return "-";
  }
  return char.normalize("NFKC").toLowerCase();
};

export const normalizeForMatch = (input: string): NormalizedText => {
  let text = "";
  const origin: number[] = [];
  let pendingSpace = false;
  let index = 0;
  for (const char of input) {
    if (WHITESPACE.test(char)) {
      pendingSpace = text.length > 0;
    } else {
      const normalized = normalizeChar(char);
      if (normalized) {
        if (pendingSpace) {
          text += " ";
          origin.push(index);
          pendingSpace = false;
        }
        for (const unit of normalized) {
          text += unit;
          origin.push(index);
        }
      }
    }
    index += char.length;
  }
  return { text, origin };
};

// A long quote copied with a slip or two (a wrong vowel, a dropped letter) still names one
// passage of the document: it is cut from the document as written, so the stored span stays
// verbatim. Short quotes must match exactly; a near match there could be another sentence.
const FUZZY_MIN_CHARS = 40;
const ANCHOR_CHARS = 16;
const CHARS_PER_EDIT = 80;
const LENGTH_SLACK = 3;
// Two boundary misses weigh less than one edit.
const BOUNDARY_WEIGHT = 4;

/**
 * Edits between two strings, or limit + 1 once there are more. Only the diagonal band within
 * `limit` is computed, so a long quote costs its length times a few, not its length squared.
 */
const editDistance = (a: string, b: string, limit: number): number => {
  const over = limit + 1;
  if (Math.abs(a.length - b.length) > limit) {
    return over;
  }
  let previous = new Int32Array(b.length + 1).fill(over);
  let current = new Int32Array(b.length + 1).fill(over);
  for (let j = 0; j <= Math.min(b.length, limit); j += 1) {
    previous[j] = j;
  }
  for (let i = 1; i <= a.length; i += 1) {
    const low = Math.max(1, i - limit);
    const high = Math.min(b.length, i + limit);
    current[low - 1] = low === 1 ? i : over;
    let rowMin = over;
    for (let j = low; j <= high; j += 1) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      const value = Math.min(
        over,
        (previous[j] ?? over) + 1,
        (current[j - 1] ?? over) + 1,
        (previous[j - 1] ?? over) + cost
      );
      current[j] = value;
      rowMin = Math.min(rowMin, value);
    }
    if (high < b.length) {
      current[high + 1] = over;
    }
    if (rowMin > limit) {
      return over;
    }
    [previous, current] = [current, previous];
  }
  return previous[b.length] ?? over;
};

const occurrences = (haystack: string, needle: string): number[] => {
  const found: number[] = [];
  for (
    let at = haystack.indexOf(needle);
    at !== -1;
    at = haystack.indexOf(needle, at + 1)
  ) {
    found.push(at);
  }
  return found;
};

interface Window {
  found: number;
  length: number;
}

/** Passages a quote could copy: those that open as it opens, or close as it closes. */
const windowsOf = (document: string, needle: string): Window[] => {
  const lengths = Array.from(
    { length: LENGTH_SLACK * 2 + 1 },
    (_, k) => needle.length - LENGTH_SLACK + k
  );
  const opening = occurrences(document, needle.slice(0, ANCHOR_CHARS));
  const closing = occurrences(document, needle.slice(-ANCHOR_CHARS)).map(
    (at) => at + ANCHOR_CHARS
  );
  return [
    ...opening.flatMap((found) => lengths.map((length) => ({ found, length }))),
    ...closing.flatMap((end) =>
      lengths.map((length) => ({ found: end - length, length }))
    ),
  ].filter((w) => w.found >= 0 && w.found + w.length <= document.length);
};

/** Where in the document a long, slightly miscopied quote sits, when only one place fits. */
const nearMatch = (document: string, needle: string): Window | null => {
  if (needle.length < FUZZY_MIN_CHARS) {
    return null;
  }
  const limit = Math.max(1, Math.floor(needle.length / CHARS_PER_EDIT));
  let best: (Window & { score: number }) | null = null;
  let tied = false;
  for (const window of windowsOf(document, needle)) {
    const passage = document.slice(window.found, window.found + window.length);
    const edits = editDistance(needle, passage, limit);
    // Among equally near cuts of one passage, the one that opens and closes where the quote does.
    const score =
      edits +
      (Number(passage[0] !== needle[0]) +
        Number(passage.at(-1) !== needle.at(-1))) /
        BOUNDARY_WEIGHT;
    if (edits > limit) {
      continue;
    }
    if (!best || score < best.score) {
      best = { ...window, score };
      tied = false;
    } else if (
      score === best.score &&
      Math.abs(window.found - best.found) > LENGTH_SLACK
    ) {
      // The same slips fit two passages: the quote names neither.
      tied = true;
    }
  }
  return best && !tied ? best : null;
};

export interface VerifiedSpan {
  start: number;
  end: number;
  text: string;
}

export const createSpanVerifier = (documentText: string) => {
  const normalizedDocument = normalizeForMatch(documentText);

  return function verifySpan(span: string): VerifiedSpan | null {
    const needle = normalizeForMatch(span).text;
    if (needle.length < MIN_SPAN_CHARS) {
      return null;
    }
    const exact = normalizedDocument.text.indexOf(needle);
    const match =
      exact === -1
        ? nearMatch(normalizedDocument.text, needle)
        : { found: exact, length: needle.length };
    if (!match) {
      return null;
    }
    const start = normalizedDocument.origin[match.found];
    const last = normalizedDocument.origin[match.found + match.length - 1];
    if (start === undefined || last === undefined) {
      return null;
    }
    const lastChar = documentText.codePointAt(last) ?? 0;
    const end = last + (lastChar > 0xff_ff ? 2 : 1);
    return { start, end, text: documentText.slice(start, end) };
  };
};
