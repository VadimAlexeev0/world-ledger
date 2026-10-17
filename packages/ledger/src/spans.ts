// Verbatim span verification. Models may normalize typography while quoting, so both
// sides are normalized identically; the stored span is always cut from the original text.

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
    const found = normalizedDocument.text.indexOf(needle);
    if (found === -1) {
      return null;
    }
    const start = normalizedDocument.origin[found];
    const last = normalizedDocument.origin[found + needle.length - 1];
    if (start === undefined || last === undefined) {
      return null;
    }
    const lastChar = documentText.codePointAt(last) ?? 0;
    const end = last + (lastChar > 0xff_ff ? 2 : 1);
    return { start, end, text: documentText.slice(start, end) };
  };
};
