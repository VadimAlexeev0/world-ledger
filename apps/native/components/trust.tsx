import { View } from "react-native";

import { Mono } from "@/components/type";
import { useAppTheme } from "@/contexts/app-theme-context";

export const trustLabels = [
  "confirmed",
  "corroborated",
  "contested",
  "unverified",
  "doubtful",
] as const;

export type TrustLabel = (typeof trustLabels)[number];

// The single trust colour system: ink tones that read on paper and on night.
const palette: Record<TrustLabel, { light: string; dark: string }> = {
  confirmed: { light: "#2f6a3c", dark: "#86c495" },
  corroborated: { light: "#2c5884", dark: "#93b7de" },
  contested: { light: "#946300", dark: "#e2b65a" },
  unverified: { light: "#6b6862", dark: "#a8a49c" },
  doubtful: { light: "#9a2f2b", dark: "#e5928c" },
};

const isTrustLabel = (value: string): value is TrustLabel =>
  (trustLabels as readonly string[]).includes(value);

export const useTrustColor = (label: TrustLabel): string => {
  const { isDark } = useAppTheme();
  return isDark ? palette[label].dark : palette[label].light;
};

export const TrustBadge = ({
  label,
  count,
}: {
  label: string | null | undefined;
  count?: number;
}) => {
  const known = label && isTrustLabel(label) ? label : "unverified";
  const color = useTrustColor(known);
  const text = label ?? "unassessed";
  const suffix = count === undefined ? "" : ` ${count}`;
  return (
    <View
      accessibilityLabel={`Trust ${text}${suffix}`}
      className="flex-row items-center gap-1.5 self-start rounded-sm border px-1.5 py-0.5"
      style={{ borderColor: color }}
    >
      <View
        className="size-1.5 rounded-full"
        style={{ backgroundColor: color }}
      />
      <Mono className="text-[10px] tracking-wider uppercase" style={{ color }}>
        {text}
        {suffix}
      </Mono>
    </View>
  );
};

export const TrustSummary = ({
  summary,
}: {
  summary: Partial<Record<TrustLabel, number>> | null | undefined;
}) => {
  const entries = trustLabels.filter((label) => (summary?.[label] ?? 0) > 0);
  if (entries.length === 0) {
    return null;
  }
  return (
    <View className="flex-row flex-wrap gap-1.5">
      {entries.map((label) => (
        <TrustBadge key={label} label={label} count={summary?.[label]} />
      ))}
    </View>
  );
};
