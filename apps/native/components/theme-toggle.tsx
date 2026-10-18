import * as Haptics from "expo-haptics";
import { Platform, Pressable } from "react-native";

import { Kicker } from "@/components/type";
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
      <Kicker className="text-foreground">{isLight ? "Dark" : "Light"}</Kicker>
    </Pressable>
  );
};
