// What text must fit (WRITING.md §7): the budgets come from the smallest place each text is drawn.
// "At most" is a hard limit; "about" allows a tenth more. Code checks them the way it checks
// citations, and text over budget goes back to the writer with the place it must fit.

const ABOUT = 1.1;
const about = (n: number) => Math.floor(n * ABOUT);

export const FIT = {
  title: { chars: 70, where: "a story card's two lines of title" },
  standfirst: {
    sentences: 2,
    words: about(60),
    firstWords: about(30),
    where: "the card and peek, which show its first sentence alone",
  },
  statement: { words: about(35), perBlock: 6 },
  eventHeadline: {
    chars: 60,
    where: "a wide timeline tile's three short lines",
  },
  disputeQuestion: { chars: 60, where: "a medium tile's two lines of title" },
  caption: { chars: 30, where: "a small tile's one line of label" },
  figureLabel: {
    chars: 40,
    where: "a small tile's two lines under the number",
  },
  whatsNextLabel: {
    chars: 50,
    where: "a small tile's label for the next date",
  },
  // A quote is never trimmed: a longer span needs a larger tile, and past the large tile's room
  // the editor picks another.
  quote: { medium: 200, large: 320 },
  analysis: { min: 2, max: 4, words: about(100) },
  topicSummary: { min: 2, max: 3, words: about(70) },
  // A topic's name, as the topic page's title and a card's label (store/src/topic-names.ts).
  topicName: { min: 3, max: 80 },
  revisionReason: { words: 12 },
} as const;

const WORD = /\S+/gu;

export const wordCount = (text: string): number =>
  text.match(WORD)?.length ?? 0;
