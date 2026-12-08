import type { DocumentSentence } from "./sentences";
import { createSpanVerifier, normalizeForMatch } from "./spans";

// A model cites a document by sentence number, and may narrow the citation to a quote inside the
// sentences it names. Code resolves both to verbatim text, or says exactly what failed so the
// model can fix it.

export interface Citation {
  sentences: number[];
  quote?: string | null;
}

export interface CitedSpan {
  sentences: number[];
  // Offsets into the body: text === body.slice(start, end).
  start: number;
  end: number;
  text: string;
  // Whether the span is a quote inside the sentences rather than the sentences whole.
  quoted: boolean;
}

export type CitationResult =
  | { ok: true; span: CitedSpan }
  | { ok: false; error: string };

// A citation names a passage, not a section: a few sentences at most.
export const MAX_CITED_SENTENCES = 4;
// Below this a quote could match by chance; it must then match exactly.
const MIN_QUOTE_CHARS = 3;
// Shown in an error, so a model sees what the sentence says without the whole document again.
const EXCERPT_CHARS = 240;

// Quotation marks around a quote are the model's, not the document's: a sentence that opens
// inside someone's speech has no opening mark of its own.
const EDGE_MARKS = /^["'“”‘’«»„‹›]+|["'“”‘’«»„‹›]+$/gu;

const excerpt = (text: string): string =>
  text.length > EXCERPT_CHARS ? `${text.slice(0, EXCERPT_CHARS)}…` : text;

const isConsecutive = (numbers: number[]): boolean =>
  numbers.every((n, i) => i === 0 || n === (numbers[i - 1] ?? 0) + 1);

const label = (numbers: number[]): string =>
  numbers.length === 1 ? `s${numbers[0]}` : `s${numbers[0]}–s${numbers.at(-1)}`;

/** Where a quote sits in a passage, as offsets into it: exactly, or with a slip or two. */
const locate = (
  range: string,
  quote: string
): { start: number; end: number } | null => {
  const needle = normalizeForMatch(quote).text;
  const haystack = normalizeForMatch(range);
  const exact =
    needle.length >= MIN_QUOTE_CHARS ? haystack.text.indexOf(needle) : -1;
  if (exact !== -1) {
    const start = haystack.origin[exact] ?? 0;
    const lastIndex = haystack.origin[exact + needle.length - 1] ?? 0;
    const end =
      lastIndex + ((range.codePointAt(lastIndex) ?? 0) > 0xff_ff ? 2 : 1);
    return { start, end };
  }
  // A long quote copied with a slip or two still names one passage; it is cut as written.
  const near = createSpanVerifier(range)(quote);
  return near ? { start: near.start, end: near.end } : null;
};

export const createCitationChecker = (
  body: string,
  sentences: DocumentSentence[]
) => {
  const byNumber = new Map(sentences.map((s) => [s.n, s]));

  return function checkCitation(citation: Citation): CitationResult {
    const numbers = [...new Set(citation.sentences)].toSorted((a, b) => a - b);
    if (numbers.length === 0) {
      return { ok: false, error: "cite at least one sentence" };
    }
    const missing = numbers.filter((n) => !byNumber.has(n));
    if (missing.length > 0) {
      return {
        ok: false,
        error: `${missing.map((n) => `s${n}`).join(", ")} ${missing.length === 1 ? "does" : "do"} not exist; the document has s1–s${sentences.length}`,
      };
    }
    if (!isConsecutive(numbers)) {
      return {
        ok: false,
        error: `cited sentences must be consecutive; got ${numbers.map((n) => `s${n}`).join(", ")}. Cite each passage separately`,
      };
    }
    if (numbers.length > MAX_CITED_SENTENCES) {
      return {
        ok: false,
        error: `cite at most ${MAX_CITED_SENTENCES} sentences; narrow ${label(numbers)} to the ones that carry it`,
      };
    }
    const first = byNumber.get(numbers[0] ?? 0);
    const last = byNumber.get(numbers.at(-1) ?? 0);
    if (!(first && last)) {
      return { ok: false, error: "cited sentences not found" };
    }
    const range = body.slice(first.start, last.end);
    const quote = citation.quote?.trim();
    if (!quote) {
      return {
        ok: true,
        span: {
          sentences: numbers,
          start: first.start,
          end: last.end,
          text: range,
          quoted: false,
        },
      };
    }
    const found =
      locate(range, quote) ?? locate(range, quote.replace(EDGE_MARKS, ""));
    if (!found) {
      return {
        ok: false,
        error: `the quote "${excerpt(quote)}" is not in ${label(numbers)}, which reads: "${excerpt(range)}". Quote the words exactly as written, or cite without a quote`,
      };
    }
    return {
      ok: true,
      span: {
        sentences: numbers,
        start: first.start + found.start,
        end: first.start + found.end,
        text: range.slice(found.start, found.end),
        quoted: true,
      },
    };
  };
};
