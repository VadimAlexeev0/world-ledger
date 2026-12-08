import type { ReactNode } from "react";
import {
  Modal,
  Pressable,
  ScrollView,
  View,
  useWindowDimensions,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { Txt } from "@/components/txt";
import { GUTTER, radius, useColors } from "@/lib/theme";

// A sheet along the bottom (design.md §9: a tap peeks, and the peek opens as a bottom sheet). React
// Native's own Modal carries it, so it needs no gesture library: the scrim or the Close button
// dismisses it, and Android's back button too.

const MAX_SHARE = 0.82;

export const Sheet = ({
  open,
  onClose,
  title,
  children,
  footer,
}: {
  open: boolean;
  onClose: () => void;
  title?: string;
  children: ReactNode;
  footer?: ReactNode;
}) => {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const { height } = useWindowDimensions();
  return (
    <Modal
      visible={open}
      transparent
      animationType="slide"
      onRequestClose={onClose}
      statusBarTranslucent
      navigationBarTranslucent
    >
      <View style={{ flex: 1, justifyContent: "flex-end" }}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Close"
          onPress={onClose}
          style={{
            position: "absolute",
            top: 0,
            right: 0,
            bottom: 0,
            left: 0,
            backgroundColor: colors["rd-scrim"],
          }}
        />
        <View
          accessibilityViewIsModal
          style={{
            maxHeight: height * MAX_SHARE,
            backgroundColor: colors["rd-bg"],
            borderTopLeftRadius: radius.sheet,
            borderTopRightRadius: radius.sheet,
            paddingBottom: insets.bottom + 8,
            // One shadow for everything that floats (design.md §2.5).
            elevation: 24,
            shadowColor: "#000",
            shadowOpacity: 0.12,
            shadowRadius: 20,
          }}
        >
          <View className="items-center pt-2.5 pb-1">
            <View
              style={{
                width: 36,
                height: 5,
                borderRadius: 3,
                backgroundColor: colors["rd-hair-2"],
              }}
            />
          </View>
          <View
            className="flex-row items-center justify-between"
            style={{ paddingHorizontal: GUTTER, minHeight: 44 }}
          >
            <Txt t="headline" numberOfLines={1} style={{ flex: 1 }}>
              {title ?? ""}
            </Txt>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Close"
              onPress={onClose}
              hitSlop={10}
              className="active:opacity-50"
            >
              <Txt t="callout" color="rd-accent" weight={500}>
                Close
              </Txt>
            </Pressable>
          </View>
          <ScrollView
            style={{ flexGrow: 0 }}
            contentContainerStyle={{
              paddingHorizontal: GUTTER,
              paddingBottom: 12,
            }}
          >
            {children}
          </ScrollView>
          {footer && (
            <View style={{ paddingHorizontal: GUTTER, paddingTop: 8 }}>
              {footer}
            </View>
          )}
        </View>
      </View>
    </Modal>
  );
};
