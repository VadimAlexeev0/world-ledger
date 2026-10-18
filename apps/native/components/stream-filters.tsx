import { useState } from "react";
import type { ReactNode } from "react";
import { Pressable, ScrollView, View } from "react-native";

import { GUTTER } from "@/components/screen";
import { TrustMark } from "@/components/trust";
import { Body, Kicker, Rule } from "@/components/type";
import { useFamilyLabel, useMeta } from "@/hooks/use-meta";
import { joinMeta } from "@/lib/format";
import { trustLabelNames, trustLabels } from "@/lib/labels";
import type { TrustLabel } from "@/lib/labels";

export interface StreamFilter {
  family: string | null;
  label: TrustLabel | null;
}

export const isFiltered = (filter: StreamFilter): boolean =>
  filter.family !== null || filter.label !== null;

const Chip = ({
  label,
  selected,
  onPress,
  mark,
}: {
  label: string;
  selected: boolean;
  onPress: () => void;
  mark?: ReactNode;
}) => (
  <Pressable
    accessibilityRole="button"
    accessibilityLabel={label}
    accessibilityState={{ selected }}
    onPress={onPress}
    className={
      selected
        ? "border-foreground bg-foreground min-h-8 flex-row items-center gap-1.5 rounded-full border px-3 active:opacity-60"
        : "border-border min-h-8 flex-row items-center gap-1.5 rounded-full border px-3 active:opacity-60"
    }
  >
    {mark}
    <Body
      className={
        selected
          ? "text-background text-[13px] leading-5"
          : "text-[13px] leading-5"
      }
    >
      {label}
    </Body>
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

/**
 * One line naming the active filters; the family and label choices open beneath it.
 * Null means all, as in the stream's input.
 */
export const StreamFilters = ({
  value,
  onChange,
}: {
  value: StreamFilter;
  onChange: (next: StreamFilter) => void;
}) => {
  const { data: meta } = useMeta();
  const familyLabel = useFamilyLabel();
  const [open, setOpen] = useState(false);
  const active = isFiltered(value);
  const summary = active
    ? joinMeta([
        value.family ? familyLabel(value.family) : null,
        value.label ? trustLabelNames[value.label] : null,
      ])
    : "All news";

  return (
    <View>
      <View
        className="min-h-11 flex-row items-center justify-between gap-3"
        style={{ paddingHorizontal: GUTTER }}
      >
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`Filter: ${summary}`}
          accessibilityState={{ expanded: open }}
          hitSlop={8}
          onPress={() => setOpen(!open)}
          className="flex-1 flex-row items-center gap-2 py-2 active:opacity-60"
        >
          <Kicker className="text-foreground">Filter</Kicker>
          <Body className="text-muted flex-1 text-sm" numberOfLines={1}>
            {summary} {open ? "▴" : "▾"}
          </Body>
        </Pressable>
        {active ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Clear filters"
            hitSlop={8}
            onPress={() => onChange({ family: null, label: null })}
            className="py-2 active:opacity-60"
          >
            <Kicker className="text-foreground">Clear</Kicker>
          </Pressable>
        ) : null}
      </View>
      {open ? (
        <View className="gap-2 pb-3">
          <ChipScroller label="Kind of news">
            <Chip
              label="All news"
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
          <ChipScroller label="Claim label">
            <Chip
              label="Any label"
              selected={value.label === null}
              onPress={() => onChange({ ...value, label: null })}
            />
            {trustLabels.map((label) => (
              <Chip
                key={label}
                label={trustLabelNames[label]}
                mark={<TrustMark label={label} />}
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
        </View>
      ) : null}
      <Rule />
    </View>
  );
};
