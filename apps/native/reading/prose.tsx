import { isException } from "@world-ledger/views/standing";
import type { SentenceView } from "@world-ledger/views/views/base";
import { Text, View } from "react-native";

import { Txt } from "@/components/txt";
import type { TypeName } from "@/lib/theme";

import { StandingGlyph } from "./marks";
import { usePeek } from "./peek";

// Prose told sentence by sentence (design.md §3, "How loud, by place"): a sentence short of
// established ends with its glyph; a tap on a sentence peeks the claims under it, a tap on a name
// peeks the name. Touch has no pointing, so established sentences show nothing at rest (§9).

// The most claims one sentence peek may ask for (packages/views/src/views/peek.ts).
const MAX_SENTENCE_CLAIMS = 24;

const Sentence = ({ sentence, t }: { sentence: SentenceView; t: TypeName }) => {
  const peek = usePeek();
  const claimIds = sentence.claimIds.slice(0, MAX_SENTENCE_CLAIMS);
  const onPress =
    claimIds.length > 0
      ? () => peek({ type: "sentence", claimIds })
      : undefined;
  return (
    <Text onPress={onPress} suppressHighlighting={false}>
      {sentence.segments.map((s, i) =>
        s.kind === "ref" ? (
          <Txt
            // Segments are positional within their sentence.
            // oxlint-disable-next-line react/no-array-index-key
            key={i}
            t={t}
            weight={500}
            accessibilityRole="link"
            onPress={() => peek({ type: s.ref.type, id: s.ref.id })}
          >
            {s.text}
          </Txt>
        ) : (
          // oxlint-disable-next-line react/no-array-index-key
          <Txt key={i} t={t}>
            {s.text}
          </Txt>
        )
      )}
      {isException(sentence.standing) && (
        <>
          <Txt t={t}>{" "}</Txt>
          <View style={{ paddingBottom: 1 }}>
            <StandingGlyph standing={sentence.standing} size={9} />
          </View>
        </>
      )}
      <Txt t={t}> </Txt>
    </Text>
  );
};

/** A paragraph of sentences, each tappable for what it rests on. */
export const Prose = ({
  sentences,
  t = "body",
}: {
  sentences: readonly SentenceView[];
  t?: TypeName;
}) => (
  <Txt t={t}>
    {sentences.map((s, i) => (
      // oxlint-disable-next-line react/no-array-index-key
      <Sentence key={i} sentence={s} t={t} />
    ))}
  </Txt>
);
