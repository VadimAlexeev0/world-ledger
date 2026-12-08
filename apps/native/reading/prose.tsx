import type { ColorToken } from "@world-ledger/ui/tokens/colors";
import { isException } from "@world-ledger/views/standing";
import type { SentenceView } from "@world-ledger/views/views/base";
import { Text, View } from "react-native";

import { Txt } from "@/components/txt";
import { useColors } from "@/lib/theme";
import type { TypeName } from "@/lib/theme";

import { StandingGlyph } from "./marks";
import { usePeek } from "./peek";

// Prose told sentence by sentence (design.md §3, "How loud, by place"): a sentence short of
// established ends with its glyph; a tap on a sentence peeks the claims under it, a tap on a name
// peeks the name. Touch has no pointing, so established sentences show nothing at rest (§9).

// The most claims one sentence peek may ask for (packages/views/src/views/peek.ts).
const MAX_SENTENCE_CLAIMS = 24;

const Sentence = ({
  sentence,
  t,
  color,
}: {
  sentence: SentenceView;
  t: TypeName;
  color: ColorToken;
}) => {
  const peek = usePeek();
  const colors = useColors();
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
            color={color}
            // A name reads at text weight with a faint underline, as on the web (design.md §6).
            style={{
              textDecorationLine: "underline",
              textDecorationColor: colors["rd-hair-2"],
            }}
            accessibilityRole="link"
            onPress={() => peek({ type: s.ref.type, id: s.ref.id })}
          >
            {s.text}
          </Txt>
        ) : (
          // oxlint-disable-next-line react/no-array-index-key
          <Txt key={i} t={t} color={color}>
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
  color = "rd-ink",
}: {
  sentences: readonly SentenceView[];
  t?: TypeName;
  color?: ColorToken;
}) => (
  <Txt t={t} color={color}>
    {sentences.map((s, i) => (
      // oxlint-disable-next-line react/no-array-index-key
      <Sentence key={i} sentence={s} t={t} color={color} />
    ))}
  </Txt>
);
