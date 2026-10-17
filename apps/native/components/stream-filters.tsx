import type { ReactNode } from "react";
import { Pressable, ScrollView, View } from "react-native";

import { GUTTER } from "@/components/screen";
import { trustLabels } from "@/components/trust";
import type { TrustLabel } from "@/components/trust";
import { Mono, Rule } from "@/components/type";
import { useMeta } from "@/hooks/use-meta";

export interface StreamFilter {
  family: string | null;
  label: TrustLabel | null;
}

const Chip = ({
  label,
  selected,
  onPress,
}: {
  label: string;
  selected: boolean;
  onPress: () => void;
}) => (
  <Pressable
    accessibilityRole="button"
    accessibilityLabel={label}
    accessibilityState={{ selected }}
    onPress={onPress}
    className={
      selected
        ? "border-foreground bg-foreground rounded-sm border px-2 py-1 active:opacity-60"
        : "border-border rounded-sm border px-2 py-1 active:opacity-60"
    }
  >
    <Mono
      className={
        selected
          ? "text-background tracking-wider uppercase"
          : "text-foreground tracking-wider uppercase"
      }
    >
      {label}
    </Mono>
  </Pressable>
);

const ChipScroller = ({
  label,
  children,
}: {
  label: string;
  children: ReactNode;
}) => (
  <ScrollView
    horizontal
    accessibilityLabel={label}
    showsHorizontalScrollIndicator={false}
    contentContainerStyle={{ gap: 8, paddingHorizontal: GUTTER }}
  >
    {children}
  </ScrollView>
);

/** Family and trust filters with the stream's input semantics: null means all. */
export const StreamFilters = ({
  value,
  onChange,
}: {
  value: StreamFilter;
  onChange: (next: StreamFilter) => void;
}) => {
  const { data: meta } = useMeta();
  return (
    <View className="gap-2 pt-3">
      <ChipScroller label="Family">
        <Chip
          label="All"
          selected={value.family === null}
          onPress={() => onChange({ ...value, family: null })}
        />
        {meta?.families.map((family) => (
          <Chip
            key={family.id}
            label={family.label}
            selected={value.family === family.id}
            onPress={() =>
              onChange({
                ...value,
                family: value.family === family.id ? null : family.id,
              })
            }
          />
        ))}
      </ChipScroller>
      <ChipScroller label="Trust">
        <Chip
          label="Any trust"
          selected={value.label === null}
          onPress={() => onChange({ ...value, label: null })}
        />
        {trustLabels.map((label) => (
          <Chip
            key={label}
            label={label}
            selected={value.label === label}
            onPress={() =>
              onChange({
                ...value,
                label: value.label === label ? null : label,
              })
            }
          />
        ))}
      </ChipScroller>
      <Rule className="mt-1" />
    </View>
  );
};
