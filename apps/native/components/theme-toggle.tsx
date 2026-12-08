import * as Haptics from "expo-haptics";
import { Platform, Pressable } from "react-native";

import { Txt } from "@/components/txt";
import { useAppTheme } from "@/contexts/app-theme-context";

export const ThemeToggle = () => {
  const { toggleTheme, isLight } = useAppTheme();

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={
        isLight ? "Switch to dark theme" : "Switch to light theme"
      }
      hitSlop={8}
      onPress={() => {
        if (Platform.OS === "ios") {
          Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
        }
        toggleTheme();
      }}
      className="px-2.5 py-2"
    >
      <Txt t="callout" color="rd-accent" weight={500}>
        {isLight ? "Dark" : "Light"}
      </Txt>
    </Pressable>
  );
};
