import { isException } from "@world-ledger/reader/standing";
import type { SentenceView } from "@world-ledger/reader/views/base";
import { cn } from "@world-ledger/ui/lib/utils";
import { useState } from "react";

import { StandingGlyph } from "./marks";
import { usePeek } from "./peek/peek";
import { RefLink } from "./peek/ref-link";
import { usePeekTrigger } from "./peek/trigger";

/**
 * The mark after a sentence. An exception (disputed, not yet corroborated, doubtful) always shows
 * its glyph; an established sentence shows a quiet dot only while the reader points at it, or on
 * touch once the sentence is tapped. Either way the mark opens the claims and sources behind it.
 */
export const SentenceMark = ({ sentence }: { sentence: SentenceView }) => {
  const trigger = usePeekTrigger({
    type: "sentence",
    claimIds: sentence.claimIds,
    standing: sentence.standing,
    check: sentence.check,
  });
  const loud = isException(sentence.standing);
  return (
    <button
      type="button"
      {...trigger}
      className={cn(
        "rd-mark rd-focus inline-flex h-[1em] translate-y-[0.14em] items-center justify-center rounded-full align-baseline",
        loud
          ? "ml-[0.3em] w-[1em]"
          : "-mr-[0.5em] ml-[0.1em] w-[0.5em] opacity-0 group-hover/sentence:opacity-100 focus-visible:opacity-100"
      )}
      aria-label={`Sources for this sentence: ${sentence.sources.length} ${sentence.sources.length === 1 ? "outlet" : "outlets"}`}
    >
      <StandingGlyph
        standing={sentence.standing}
        size={loud ? 10 : 6}
        className={loud ? undefined : "text-rd-ink-3"}
      />
    </button>
  );
};

export const SentenceText = ({ sentence }: { sentence: SentenceView }) => (
  <>
    {sentence.segments.map((segment, i) =>
      segment.kind === "ref" ? (
        // oxlint-disable-next-line react/no-array-index-key -- segments are fixed for a sentence
        <RefLink key={i} target={segment.ref}>
          {segment.text}
        </RefLink>
      ) : (
        // oxlint-disable-next-line react/no-array-index-key -- segments are fixed for a sentence
        <span key={i}>{segment.text}</span>
      )
    )}
  </>
);

const Sentence = ({ sentence }: { sentence: SentenceView }) => {
  const { touching } = usePeek();
  // A finger cannot point, so a tap on the sentence shows its quiet dot instead.
  const [tapped, setTapped] = useState(false);
  return (
    // oxlint-disable-next-line jsx-a11y/click-events-have-key-events, jsx-a11y/no-static-element-interactions -- a tap only reveals the mark, which the keyboard reaches by itself
    <span
      className="rd-sentence group/sentence"
      data-tapped={tapped ? "" : undefined}
      onClick={() => {
        if (touching()) {
          setTapped(true);
        }
      }}
    >
      <SentenceText sentence={sentence} />
      <SentenceMark sentence={sentence} />
    </span>
  );
};

/** Running prose: sentences in a paragraph, each with its mark. */
export const Prose = ({
  sentences,
  className,
}: {
  sentences: SentenceView[];
  className?: string;
}) => (
  <p className={className}>
    {sentences.map((s, i) => (
      // oxlint-disable-next-line react/no-array-index-key -- sentence order is fixed
      <span key={i}>
        <Sentence sentence={s} />{" "}
      </span>
    ))}
  </p>
);

/** Statements as a list, one sentence each. */
export const Statements = ({ sentences }: { sentences: SentenceView[] }) => (
  <ul className="space-y-4">
    {sentences.map((s, i) => (
      // oxlint-disable-next-line react/no-array-index-key -- sentence order is fixed
      <li key={i} className="rd-body text-rd-ink">
        <Sentence sentence={s} />
      </li>
    ))}
  </ul>
);
