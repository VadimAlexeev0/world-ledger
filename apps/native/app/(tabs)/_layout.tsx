import { router, Tabs } from "expo-router";
import { useThemeColor } from "heroui-native";
import { Pressable, StyleSheet } from "react-native";

import { Mono, monoFamily, serifFamily } from "@/components/type";

const SearchButton = () => (
  <Pressable
    accessibilityRole="button"
    accessibilityLabel="Search"
    hitSlop={8}
    onPress={() => router.push("/search")}
    className="px-4 active:opacity-60"
  >
    <Mono className="text-foreground tracking-widest uppercase">Search</Mono>
  </Pressable>
);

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
        // Typographic tabs, no icon font.
        tabBarIconStyle: { display: "none" },
        tabBarLabelPosition: "beside-icon",
        tabBarLabelStyle: {
          fontFamily: monoFamily,
          fontSize: 11,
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
      <Tabs.Screen name="index" options={{ title: "Stream" }} />
      <Tabs.Screen name="theses" options={{ title: "Theses" }} />
      <Tabs.Screen name="topics" options={{ title: "Topics" }} />
      <Tabs.Screen
        name="account"
        options={{
          title: "Account",
          headerRight: undefined,
        }}
      />
    </Tabs>
  );
};

export default TabLayout;
