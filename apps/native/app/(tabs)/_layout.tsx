import { Tabs } from "expo-router";
import { useThemeColor } from "heroui-native";
import { StyleSheet } from "react-native";

import { serifFamily } from "@/components/type";

const TabLayout = () => {
  const foreground = useThemeColor("foreground");
  const background = useThemeColor("background");
  const muted = useThemeColor("muted");
  const separator = useThemeColor("separator");

  return (
    <Tabs
      screenOptions={{
        headerStyle: { backgroundColor: background },
        headerShadowVisible: false,
        headerTintColor: foreground,
        headerTitleStyle: { fontFamily: serifFamily, color: foreground },
        tabBarActiveTintColor: foreground,
        tabBarInactiveTintColor: muted,
        // Typographic tabs, no icon font.
        tabBarIconStyle: { display: "none" },
        tabBarLabelPosition: "beside-icon",
        tabBarLabelStyle: {
          fontSize: 11,
          fontWeight: "600",
          letterSpacing: 1.2,
          textTransform: "uppercase",
        },
        tabBarStyle: {
          backgroundColor: background,
          borderTopColor: separator,
          borderTopWidth: StyleSheet.hairlineWidth,
          elevation: 0,
        },
        sceneStyle: { backgroundColor: background },
      }}
    >
      <Tabs.Screen name="index" options={{ title: "Today" }} />
      <Tabs.Screen name="account" options={{ title: "Account" }} />
    </Tabs>
  );
};

export default TabLayout;
