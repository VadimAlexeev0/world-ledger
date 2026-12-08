import type { ColorToken } from "@world-ledger/ui/tokens/colors";
import { standingNames } from "@world-ledger/views/standing";
import type { Standing } from "@world-ledger/views/standing";
import { View } from "react-native";
import Svg, { Circle, Path } from "react-native-svg";

import { Txt } from "@/components/txt";
import { useColors } from "@/lib/theme";

// The verification language (design.md §3), drawn as on the web (apps/web/src/reading/marks.tsx):
// solid, ringed, half, hollow, struck, and dotted for a claim not yet judged, so a standing reads
// without colour.

const GLYPH: Record<Standing, ColorToken> = {
  established: "st-established",
  one_bloc: "st-one-bloc",
  disputed: "st-disputed",
  uncorroborated: "st-uncorroborated",
  doubtful: "st-doubtful",
  unjudged: "st-unjudged",
};

export const STANDING_TEXT: Record<Standing, ColorToken> = {
  established: "rd-ink",
  one_bloc: "rd-ink",
  disputed: "st-disputed-text",
  uncorroborated: "rd-ink-2",
  doubtful: "st-doubtful-text",
  unjudged: "rd-ink-2",
};

const STROKE = 1.3;
const DOT = 1.6;
const DOTS = "0.01 3.05";
const RINGED: ReadonlySet<Standing> = new Set([
  "one_bloc",
  "disputed",
  "uncorroborated",
  "doubtful",
]);

export const StandingGlyph = ({
  standing,
  size = 10,
}: {
  standing: Standing;
  size?: number;
}) => {
  const colour = useColors()[GLYPH[standing]];
  return (
    <Svg
      viewBox="0 0 10 10"
      width={size}
      height={size}
      accessibilityLabel={standingNames[standing]}
    >
      {standing === "established" && (
        <Circle cx="5" cy="5" r="4.5" fill={colour} />
      )}
      {standing === "unjudged" && (
        <Circle
          cx="5"
          cy="5"
          r="3.9"
          fill="none"
          stroke={colour}
          strokeWidth={DOT}
          strokeLinecap="round"
          strokeDasharray={DOTS}
        />
      )}
      {RINGED.has(standing) && (
        <Circle
          cx="5"
          cy="5"
          r="3.9"
          fill="none"
          stroke={colour}
          strokeWidth={STROKE}
        />
      )}
      {standing === "one_bloc" && (
        <Circle cx="5" cy="5" r="1.9" fill={colour} />
      )}
      {standing === "disputed" && (
        <Path d="M5 1.1 A3.9 3.9 0 0 1 5 8.9 Z" fill={colour} />
      )}
      {standing === "doubtful" && (
        <Path
          d="M2.3 7.7 L7.7 2.3"
          stroke={colour}
          strokeWidth={STROKE}
          strokeLinecap="round"
        />
      )}
    </Svg>
  );
};

/** The glyph and the standing's name. */
export const StandingLabel = ({ standing }: { standing: Standing }) => (
  <View className="flex-row items-center gap-1.5">
    <StandingGlyph standing={standing} size={9} />
    <Txt t="footnote" color={STANDING_TEXT[standing]}>
      {standingNames[standing]}
    </Txt>
  </View>
);
