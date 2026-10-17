import { Ionicons } from "@expo/vector-icons";
import { router, Tabs } from "expo-router";
import { useThemeColor } from "heroui-native";
import type { ComponentProps } from "react";
import { Pressable, StyleSheet } from "react-native";
import type { ColorValue } from "react-native";

import { monoFamily, serifFamily } from "@/components/type";

type IconName = ComponentProps<typeof Ionicons>["name"];
interface IconProps {
  color: ColorValue;
  size: number;
}

const ICON_INSET = 2;

const TabIcon = ({ name, color, size }: IconProps & { name: IconName }) => (
  <Ionicons name={name} size={size - ICON_INSET} color={color} />
);

const streamIcon = (props: IconProps) => (
  <TabIcon name="pulse-outline" {...props} />
);
const thesesIcon = (props: IconProps) => (
  <TabIcon name="git-merge-outline" {...props} />
);
const topicsIcon = (props: IconProps) => (
  <TabIcon name="albums-outline" {...props} />
);
const accountIcon = (props: IconProps) => (
  <TabIcon name="person-outline" {...props} />
);

const SearchButton = () => {
  const foreground = useThemeColor("foreground");
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel="Search"
      hitSlop={8}
      onPress={() => router.push("/search")}
      className="px-4 active:opacity-60"
    >
      <Ionicons name="search-outline" size={20} color={foreground} />
    </Pressable>
  );
};

const renderSearch = () => <SearchButton />;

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
        headerRight: renderSearch,
        tabBarActiveTintColor: foreground,
        tabBarInactiveTintColor: muted,
        tabBarLabelStyle: {
          fontFamily: monoFamily,
          fontSize: 10,
          letterSpacing: 1,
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
      <Tabs.Screen
        name="index"
        options={{ title: "Stream", tabBarIcon: streamIcon }}
      />
      <Tabs.Screen
        name="theses"
        options={{ title: "Theses", tabBarIcon: thesesIcon }}
      />
      <Tabs.Screen
        name="topics"
        options={{ title: "Topics", tabBarIcon: topicsIcon }}
      />
      <Tabs.Screen
        name="account"
        options={{
          title: "Account",
          tabBarIcon: accountIcon,
          headerRight: undefined,
        }}
      />
    </Tabs>
  );
};

export default TabLayout;
