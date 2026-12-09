// What in a reported sentence is the speaker's: the words inside its quotation marks
// (writing.md §3, quotes). The rest is the outlet's reporting around them.

// A quotation inside a sentence that reports it: the words between double marks.
const QUOTATION = /[“"](?<words>[^“”"]+)[”"]/gu;
// Shorter quoted runs are a party's term inside reporting ("a 'witch hunt'"), not its speech.
export const MIN_QUOTED_WORDS = 4;

const wordsIn = (run: string): number =>
  run.split(/\s+/u).filter(Boolean).length;

/** The quoted runs of a sentence, in order. */
export const quotedRuns = (text: string): string[] =>
  [...text.matchAll(QUOTATION)].map((m) => (m.groups?.words ?? "").trim());

/** The runs long enough to be speech, not a term. */
export const spokenRuns = (text: string): string[] =>
  quotedRuns(text).filter((run) => wordsIn(run) >= MIN_QUOTED_WORDS);

/**
 * Whether a sentence quotes its speaker only by a term: its marks show which words are the
 * speaker's, so the rest is the outlet's, and the sentence is reporting, not a quote. On 9 Dec a
 * quote tile showed the whole of "Younes Ouayouch… described the difference… as an 'Authority Gap'"
 * as his words. A sentence with no marks at all (a party's own statement) is not this.
 */
export const quotesOnlyATerm = (text: string): boolean => {
  const runs = quotedRuns(text);
  return (
    runs.length > 0 && runs.every((run) => wordsIn(run) < MIN_QUOTED_WORDS)
  );
};
