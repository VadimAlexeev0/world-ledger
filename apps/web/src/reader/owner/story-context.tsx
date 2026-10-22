import type { SentenceView } from "@world-ledger/reader/views/base";
import type { BlockView } from "@world-ledger/reader/views/blocks";
import { createContext, use } from "react";

// What the owner's corrections on a story page choose among (LEARNING-PLAN.md §4): its events and
// their claims, for a merge or a move, and its edition's sentences with their places, for a
// rewrite. Readers never use it.

export interface SentencePlace {
  list: "standfirst" | "block";
  block: number;
  index: number;
}

export interface OwnerSentence {
  place: SentencePlace;
  // As the edition holds it, entity links in place: "[Türkiye](ent_…) signed".
  markup: string;
  // As a reader reads it.
  plain: string;
}

export interface OwnerStory {
  storyId: string;
  events: {
    id: string;
    headline: string;
    claims: { id: string; proposition: string }[];
  }[];
  sentences: OwnerSentence[];
}

const markupOf = (s: SentenceView) =>
  s.segments
    .map((g) => (g.kind === "ref" ? `[${g.text}](${g.ref.id})` : g.text))
    .join("");

const plainOf = (s: SentenceView) => s.segments.map((g) => g.text).join("");

/** Every sentence of the edition with its place: the standfirst, then each prose block's. */
export const sentencesOf = (
  standfirst: SentenceView[],
  blocks: BlockView[]
): OwnerSentence[] => [
  ...standfirst.map((s, index) => ({
    place: { list: "standfirst" as const, block: 0, index },
    markup: markupOf(s),
    plain: plainOf(s),
  })),
  ...blocks.flatMap((b, block) =>
    b.kind === "facts" || b.kind === "analysis"
      ? b.sentences.map((s, index) => ({
          place: { list: "block" as const, block, index },
          markup: markupOf(s),
          plain: plainOf(s),
        }))
      : []
  ),
];

const OwnerStoryContext = createContext<OwnerStory | null>(null);

export const OwnerStoryProvider = OwnerStoryContext;

/** The story page's records for the owner's corrections, or null off a story page. */
export const useOwnerStory = () => use(OwnerStoryContext);
