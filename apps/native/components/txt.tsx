import type { ColorToken } from "@world-ledger/ui/tokens/colors";
import { Text } from "react-native";
import type { TextProps, TextStyle } from "react-native";

import { type, useColors } from "@/lib/theme";
import type { TypeName } from "@/lib/theme";

type Props = TextProps & {
  t?: TypeName;
  color?: ColorToken;
  weight?: 400 | 500 | 600 | 700;
  style?: TextStyle | TextStyle[];
};

const WEIGHT_FAMILY = {
  400: "Inter_400Regular",
  500: "Inter_500Medium",
  600: "Inter_600SemiBold",
  700: "Inter_700Bold",
} as const;

/** Text in one of the reader's type styles (design.md §2.2), in ink unless told otherwise. */
export const Txt = ({
  t = "body",
  color = "rd-ink",
  weight,
  style,
  ...props
}: Props) => {
  const colors = useColors();
  return (
    <Text
      {...props}
      style={[
        type[t],
        { color: colors[color] },
        weight ? { fontFamily: WEIGHT_FAMILY[weight] } : null,
        style,
      ]}
    />
  );
};
