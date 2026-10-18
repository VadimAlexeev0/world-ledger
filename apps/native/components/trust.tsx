import { cn, useThemeColor } from "heroui-native";
import { View } from "react-native";
import type { ViewStyle } from "react-native";

import { Body, Serif } from "@/components/type";
import { useAppTheme } from "@/contexts/app-theme-context";
import {
  PENDING_MEANING,
  SELF_ATTESTED_NOTE,
  isTrustLabel,
  trustLabelMeanings,
  trustLabelNames,
  trustLabels,
} from "@/lib/labels";
import type { TrustLabel } from "@/lib/labels";

// The single trust colour system: ink tones that read on paper and on night.
const palette: Record<TrustLabel, { light: string; dark: string }> = {
  confirmed: { light: "#2f6a3c", dark: "#86c495" },
  corroborated: { light: "#2c5884", dark: "#93b7de" },
  contested: { light: "#946300", dark: "#e2b65a" },
  unverified: { light: "#6b6862", dark: "#a8a49c" },
  doubtful: { light: "#9a2f2b", dark: "#e5928c" },
};

// A tenth of the label's ink, behind badges.
const TINT_ALPHA = "1a";
const MARK_SIZE = 7;
const CONTESTED_SCALE = 0.85;

/** Narrows any stored label to a known one; anything else reads as pending. */
export const asTrustLabel = (
  label: string | null | undefined
): TrustLabel | null => (label && isTrustLabel(label) ? label : null);

export const useTrustColor = (label: TrustLabel | null): string => {
  const { isDark } = useAppTheme();
  const muted = useThemeColor("muted");
  if (!label) {
    return muted;
  }
  return isDark ? palette[label].dark : palette[label].light;
};

// Shape varies with the label too, so colour is never the only signal (as on the web).
const markShape = (
  label: TrustLabel | null,
  color: string,
  size: number
): ViewStyle => {
  switch (label) {
    case "confirmed": {
      return { borderRadius: size, backgroundColor: color };
    }
    case "corroborated": {
      return { borderRadius: size, backgroundColor: color, opacity: 0.8 };
    }
    case "contested": {
      const side = size * CONTESTED_SCALE;
      return {
        width: side,
        height: side,
        margin: (size - side) / 2,
        backgroundColor: color,
        transform: [{ rotate: "45deg" }],
      };
    }
    case "unverified": {
      return { borderRadius: size, borderWidth: 1.25, borderColor: color };
    }
    case "doubtful": {
      return { backgroundColor: color };
    }
    default: {
      return {
        borderRadius: size,
        borderWidth: 1,
        borderStyle: "dashed",
        borderColor: color,
      };
    }
  }
};

/** The label's mark: a coloured shape, decorative beside its name. */
export const TrustMark = ({
  label,
  size = MARK_SIZE,
}: {
  label: TrustLabel | null;
  size?: number;
}) => {
  const color = useTrustColor(label);
  return (
    <View
      accessible={false}
      importantForAccessibility="no"
      style={[{ width: size, height: size }, markShape(label, color, size)]}
    />
  );
};

export const TrustBadge = ({
  label: raw,
  size = "sm",
}: {
  label: string | null | undefined;
  size?: "sm" | "lg";
}) => {
  const label = asTrustLabel(raw);
  const color = useTrustColor(label);
  const name = label ? trustLabelNames[label] : "Pending";
  const large = size === "lg";
  return (
    <View
      accessible
      accessibilityLabel={`Trust label: ${name}`}
      className={cn(
        "flex-row items-center self-start rounded-sm border",
        large ? "gap-2 px-3 py-1.5" : "gap-1.5 px-1.5 py-0.5"
      )}
      style={{
        borderColor: color,
        borderStyle: label ? "solid" : "dashed",
        backgroundColor: label ? `${color}${TINT_ALPHA}` : undefined,
      }}
    >
      <TrustMark label={label} size={large ? 10 : MARK_SIZE} />
      <Body
        className={cn(
          "font-semibold tracking-wider uppercase",
          large ? "text-sm leading-5" : "text-[10px] leading-4"
        )}
        style={{ color }}
      >
        {name}
      </Body>
    </View>
  );
};

const LegendRow = ({ label }: { label: TrustLabel | null }) => (
  <View className="flex-row gap-3 py-2.5">
    <View className="w-28 pt-0.5">
      <TrustBadge label={label} />
    </View>
    <Body className="flex-1 text-sm leading-5">
      {label ? trustLabelMeanings[label] : PENDING_MEANING}
    </Body>
  </View>
);

/** Every label with its plain meaning, and the cap on a party's word about itself. */
export const TrustLegend = () => (
  <View>
    {trustLabels.map((label) => (
      <LegendRow key={label} label={label} />
    ))}
    <LegendRow label={null} />
    <Serif className="text-muted mt-2 text-sm leading-5 italic">
      {SELF_ATTESTED_NOTE}
    </Serif>
  </View>
);
