import { Tabs } from "expo-router";
import { NewspaperIcon, SearchIcon, WaypointsIcon } from "lucide-react-native";
import type { LucideIcon } from "lucide-react-native";
import { StyleSheet } from "react-native";
import type { ColorValue } from "react-native";

import { type, useColors } from "@/lib/theme";

// The tab bar holds Today, Graph and Search (design.md §9): a line icon over a short label, in the
// web's icon set (Lucide), ink when chosen and grey otherwise, on the page colour with a hairline.

const ICON = 22;
const STROKE = 1.75;

const TabIcon = ({ Icon, color }: { Icon: LucideIcon; color: ColorValue }) => (
  <Icon
    size={ICON}
    // The tab bar hands over the token colours it was given, which are strings.
    color={typeof color === "string" ? color : undefined}
    strokeWidth={STROKE}
  />
);

const todayIcon = ({ color }: { color: ColorValue }) => (
  <TabIcon Icon={NewspaperIcon} color={color} />
);
const graphIcon = ({ color }: { color: ColorValue }) => (
  <TabIcon Icon={WaypointsIcon} color={color} />
);
const searchIcon = ({ color }: { color: ColorValue }) => (
  <TabIcon Icon={SearchIcon} color={color} />
);

const TabLayout = () => {
  const colors = useColors();
  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        tabBarActiveTintColor: colors["rd-ink"],
        tabBarInactiveTintColor: colors["rd-ink-3"],
        tabBarLabelStyle: {
          ...type.label,
          fontSize: 11,
          lineHeight: 14,
          letterSpacing: 0,
        },
        tabBarStyle: {
          backgroundColor: colors["rd-bg"],
          borderTopColor: colors["rd-hair-2"],
          borderTopWidth: StyleSheet.hairlineWidth,
          elevation: 0,
          shadowOpacity: 0,
          paddingTop: 6,
        },
        tabBarItemStyle: { gap: 2 },
        sceneStyle: { backgroundColor: colors["rd-bg"] },
      }}
    >
      <Tabs.Screen
        name="index"
        options={{
          title: "Today",
          tabBarIcon: todayIcon,
        }}
      />
      <Tabs.Screen
        name="graph"
        options={{
          title: "Graph",
          tabBarIcon: graphIcon,
        }}
      />
      <Tabs.Screen
        name="search"
        options={{
          title: "Search",
          tabBarIcon: searchIcon,
        }}
      />
    </Tabs>
  );
};

export default TabLayout;
