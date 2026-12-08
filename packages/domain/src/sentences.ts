// Documents are cited by sentence number (owner, 20 Oct 2026). Code splits every body the same way,
// numbers the sentences from 1, and keeps each one's offsets into the body, so a citation always
// resolves to verbatim text. The version is stored with what cites it.

// sentences-2 (8 Dec 2026): a rank's bracketed status, as in "Col. (res.) Nir Hagbi", no longer
// ends a sentence; the story editor's one-sentence fact was refused four times as two.
export const SPLITTER_VERSION = "sentences-2";

export interface DocumentSentence {
  // 1-based, in reading order.
  n: number;
  // Offsets into the body: text === body.slice(start, end).
  start: number;
  end: number;
  text: string;
  // 0-based; sentences never cross a line break.
  paragraph: number;
}

// Words that end in a full stop without ending a sentence: titles, ranks, months, and the like.
// A segment ending in one of these is joined to the next.
const ABBREVIATIONS = new Set([
  "mr",
  "mrs",
  "ms",
  "dr",
  "prof",
  "st",
  "mt",
  "gen",
  "lt",
  "col",
  // A rank's status in brackets: "Col. (res.)", "Gen. (ret.)".
  "res",
  "ret",
  "maj",
  "capt",
  "cmdr",
  "adm",
  "sgt",
  "cpl",
  "pvt",
  "rep",
  "sen",
  "gov",
  "pres",
  "amb",
  "rev",
  "fr",
  "jr",
  "sr",
  "no",
  "nos",
  "vs",
  "etc",
  "approx",
  "est",
  "dept",
  "univ",
  "inc",
  "ltd",
  "corp",
  "co",
  "jan",
  "feb",
  "mar",
  "apr",
  "jun",
  "jul",
  "aug",
  "sep",
  "sept",
  "oct",
  "nov",
  "dec",
]);

// "U.S.", "U.N.", "e.g.": letters each followed by a full stop.
const DOTTED_INITIALS = /(?:^|[\s(“"'])(?:\p{L}\.){2,}$/u;
// "J." in "John F. Kennedy": a single capital letter.
const INITIAL = /(?:^|[\s(“"'])\p{Lu}\.$/u;
// The full stop may close a bracket: "(res.)".
const LAST_WORD = /(?:^|[\s(“"'])(?<word>\p{L}+)\.\)?$/u;
// A fragment this short ("1.", "a)") is a list marker, not a sentence.
const MIN_SENTENCE_CHARS = 3;
const LINE = /\r?\n/u;

const endsInAbbreviation = (text: string): boolean => {
  const trimmed = text.trimEnd();
  if (DOTTED_INITIALS.test(trimmed) || INITIAL.test(trimmed)) {
    return true;
  }
  const word = LAST_WORD.exec(trimmed)?.groups?.word;
  return word !== undefined && ABBREVIATIONS.has(word.toLowerCase());
};

// Sentence rules are the same across these locales; the segmenter is created once.
const segmenter = new Intl.Segmenter("en", { granularity: "sentence" });

interface Piece {
  start: number;
  end: number;
}

const piecesOf = (line: string, offset: number): Piece[] => {
  const pieces: Piece[] = [];
  for (const { segment, index } of segmenter.segment(line)) {
    const start = offset + index;
    const end = start + segment.length;
    const previous = pieces.at(-1);
    const previousText = previous
      ? line.slice(previous.start - offset, previous.end - offset)
      : "";
    if (
      previous &&
      (endsInAbbreviation(previousText) ||
        previousText.trim().length < MIN_SENTENCE_CHARS)
    ) {
      previous.end = end;
    } else {
      pieces.push({ start, end });
    }
  }
  return pieces;
};

/** The body's sentences, numbered from 1, each with its offsets into the body. */
export const splitSentences = (body: string): DocumentSentence[] => {
  const sentences: DocumentSentence[] = [];
  let offset = 0;
  let paragraph = 0;
  for (const line of body.split(LINE)) {
    const lineStart = offset;
    offset += line.length + 1;
    if (line.trim().length === 0) {
      continue;
    }
    for (const piece of piecesOf(line, lineStart)) {
      const raw = body.slice(piece.start, piece.end);
      const lead = raw.length - raw.trimStart().length;
      const text = raw.trim();
      if (text.length > 0) {
        const start = piece.start + lead;
        sentences.push({
          n: sentences.length + 1,
          start,
          end: start + text.length,
          text,
          paragraph,
        });
      }
    }
    paragraph += 1;
  }
  return sentences;
};

// Source text can carry markup-like characters; escaped, it cannot open or close the prompt's tags.
const escapeText = (text: string): string =>
  text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");

/** The body as a model reads it: one numbered sentence per line, paragraphs apart. */
export const numberedText = (sentences: DocumentSentence[]): string =>
  sentences
    .map((s, i) => {
      const gap = i > 0 && sentences[i - 1]?.paragraph !== s.paragraph;
      return `${gap ? "\n" : ""}[s${s.n}] ${escapeText(s.text)}`;
    })
    .join("\n");
