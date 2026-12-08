import type { UseQueryResult } from "@tanstack/react-query";
import { useState } from "react";
import type { ReactNode, Ref } from "react";
import {
  ActivityIndicator,
  Pressable,
  RefreshControl,
  ScrollView,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { Txt } from "@/components/txt";
import { GUTTER, TOUCH, radius, useColors } from "@/lib/theme";

// A reading screen's frame (design.md §8, states): loading, failed with a retry, not found, and
// the page itself, which pulls to refresh.

const BOTTOM_SPACE = 48;

const isNotFound = (error: unknown): boolean =>
  typeof error === "object" &&
  error !== null &&
  "code" in error &&
  error.code === "NOT_FOUND";

export const Centered = ({ children }: { children: ReactNode }) => {
  const colors = useColors();
  return (
    <View
      style={{
        flex: 1,
        alignItems: "center",
        justifyContent: "center",
        gap: 16,
        padding: 32,
        backgroundColor: colors["rd-bg"],
      }}
    >
      {children}
    </View>
  );
};

export const Button = ({
  label,
  onPress,
}: {
  label: string;
  onPress: () => void;
}) => {
  const colors = useColors();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      style={{
        minHeight: TOUCH,
        paddingHorizontal: 20,
        borderRadius: radius.panel,
        backgroundColor: colors["rd-tile"],
        alignItems: "center",
        justifyContent: "center",
      }}
      className="active:opacity-70"
    >
      <Txt t="callout" color="rd-accent" weight={600}>
        {label}
      </Txt>
    </Pressable>
  );
};

/** A tab screen's cover for the status bar, so the page scrolls beneath it, not through the clock. */
export const StatusShade = () => {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  return (
    <View
      pointerEvents="none"
      style={{
        position: "absolute",
        top: 0,
        left: 0,
        right: 0,
        height: insets.top,
        backgroundColor: colors["rd-bg"],
      }}
    />
  );
};

/** A scrolling page that pulls to refresh. */
export const Scroll = ({
  children,
  refetch,
  bare = false,
  ref,
}: {
  children: ReactNode;
  ref?: Ref<ScrollView>;
  refetch?: () => Promise<unknown>;
  // A tab screen has no header above it, so the page clears the status bar itself.
  bare?: boolean;
}) => {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const [refreshing, setRefreshing] = useState(false);
  const onRefresh = async () => {
    if (!refetch) {
      return;
    }
    setRefreshing(true);
    // A failed refresh leaves the page as it was; the query shows its own error.
    await refetch().catch(() => null);
    setRefreshing(false);
  };
  return (
    <View style={{ flex: 1 }}>
      <ScrollView
        ref={ref}
        style={{ flex: 1, backgroundColor: colors["rd-bg"] }}
        contentContainerStyle={{
          paddingHorizontal: GUTTER,
          paddingTop: bare ? insets.top + 12 : 8,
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
      {bare && <StatusShade />}
    </View>
  );
};

/** A query's states around the page drawn from its data. */
export const ViewState = <T,>({
  query,
  what,
  children,
}: {
  query: UseQueryResult<T>;
  // What failed to load, in words: "story", "day's stories".
  what: string;
  children: (data: T) => ReactNode;
}) => {
  if (query.isPending) {
    return (
      <Centered>
        <ActivityIndicator />
      </Centered>
    );
  }
  if (query.isError) {
    if (isNotFound(query.error)) {
      return (
        <Centered>
          <Txt t="title-3">Not found</Txt>
          <Txt t="callout" color="rd-ink-2" style={{ textAlign: "center" }}>
            {`There is no ${what} here. It may have been combined with another.`}
          </Txt>
        </Centered>
      );
    }
    return (
      <Centered>
        <Txt t="callout" color="rd-ink-2" style={{ textAlign: "center" }}>
          {`The ${what} could not be loaded. Check the connection and try again.`}
        </Txt>
        <Button label="Try again" onPress={() => query.refetch()} />
      </Centered>
    );
  }
  return <>{children(query.data)}</>;
};

/** A part of a page under its heading. */
export const Part = ({
  title,
  children,
  first = false,
}: {
  title: string;
  children: ReactNode;
  first?: boolean;
}) => (
  <View style={{ marginTop: first ? 8 : 40, gap: 12 }}>
    <Txt t="title-2" accessibilityRole="header">
      {title}
    </Txt>
    {children}
  </View>
);

export const EmptyLine = ({ children }: { children: string }) => (
  <Txt t="callout" color="rd-ink-2" style={{ paddingVertical: 12 }}>
    {children}
  </Txt>
);
