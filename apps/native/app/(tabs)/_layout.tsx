import { Tabs } from "expo-router";
import { StyleSheet } from "react-native";

import { type, useColors } from "@/lib/theme";

// The tab bar holds Today, Graph and Search (design.md §9). Typographic tabs, no icon font.

const TabLayout = () => {
  const colors = useColors();
  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        tabBarActiveTintColor: colors["rd-ink"],
        tabBarInactiveTintColor: colors["rd-ink-3"],
        tabBarIconStyle: { display: "none" },
        tabBarLabelPosition: "beside-icon",
        tabBarLabelStyle: { ...type.label, fontSize: 15 },
        tabBarStyle: {
          backgroundColor: colors["rd-bg"],
          borderTopColor: colors["rd-hair-2"],
          borderTopWidth: StyleSheet.hairlineWidth,
          elevation: 0,
        },
        sceneStyle: { backgroundColor: colors["rd-bg"] },
      }}
    >
      <Tabs.Screen name="index" options={{ title: "Today" }} />
      <Tabs.Screen name="graph" options={{ title: "Graph" }} />
      <Tabs.Screen name="search" options={{ title: "Search" }} />
    </Tabs>
  );
};

export default TabLayout;
