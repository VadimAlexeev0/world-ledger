import { Spinner } from "heroui-native";
import { useState } from "react";
import type { ReactNode } from "react";
import { Pressable, RefreshControl, ScrollView, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { Body, Kicker, Mono } from "@/components/type";

export const GUTTER = 20;
const BOTTOM_SPACE = 32;

export const usePullToRefresh = (refetch: () => Promise<unknown>) => {
  const [refreshing, setRefreshing] = useState(false);
  const onRefresh = async () => {
    setRefreshing(true);
    await refetch().catch(() => null);
    setRefreshing(false);
  };
  return { refreshing, onRefresh };
};

/** A scrolling page with pull to refresh and room for the home indicator. */
export const Screen = ({
  children,
  refetch,
}: {
  children: ReactNode;
  refetch?: () => Promise<unknown>;
}) => {
  const insets = useSafeAreaInsets();
  const { refreshing, onRefresh } = usePullToRefresh(
    refetch ?? (() => Promise.resolve())
  );
  return (
    <ScrollView
      className="bg-background flex-1"
      contentContainerStyle={{
        paddingHorizontal: GUTTER,
        paddingTop: GUTTER,
        paddingBottom: insets.bottom + BOTTOM_SPACE,
      }}
      contentInsetAdjustmentBehavior="automatic"
      keyboardShouldPersistTaps="handled"
      refreshControl={
        refetch ? (
          <RefreshControl refreshing={refreshing} onRefresh={onRefresh} />
        ) : undefined
      }
    >
      {children}
    </ScrollView>
  );
};

/** An underlined text action: show more, hide, explain. */
export const TextButton = ({
  label,
  onPress,
  expanded,
}: {
  label: string;
  onPress: () => void;
  expanded?: boolean;
}) => (
  <Pressable
    accessibilityRole="button"
    accessibilityState={expanded === undefined ? undefined : { expanded }}
    accessibilityLabel={label}
    hitSlop={8}
    onPress={onPress}
    className="self-start py-1.5 active:opacity-60"
  >
    <Body className="text-[13px] leading-5 underline">{label}</Body>
  </Pressable>
);

export const Centered = ({ children }: { children: ReactNode }) => (
  <View className="bg-background flex-1 items-center justify-center gap-4 p-8">
    {children}
  </View>
);

export const Loading = () => (
  <Centered>
    <Spinner color="default" />
  </Centered>
);

export const Failed = ({
  error,
  retry,
}: {
  error: Error | null;
  retry: () => unknown;
}) => (
  <Centered>
    <Body className="text-center">
      {error?.message ?? "Something went wrong"}
    </Body>
    <Pressable
      accessibilityRole="button"
      accessibilityLabel="Retry"
      onPress={retry}
      className="border-foreground rounded-sm border px-4 py-2 active:opacity-60"
    >
      <Kicker className="text-foreground">Retry</Kicker>
    </Pressable>
  </Centered>
);

export const Empty = ({ children }: { children: string }) => (
  <Mono className="py-6 text-center">{children}</Mono>
);

/** Spinner shown under a list while its next page loads. */
export const PageFooter = ({ loading }: { loading: boolean }) =>
  loading ? (
    <View className="py-6">
      <Spinner color="default" />
    </View>
  ) : null;
