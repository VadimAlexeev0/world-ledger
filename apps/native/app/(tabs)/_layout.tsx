import { router, Tabs } from "expo-router";
import { useThemeColor } from "heroui-native";
import { Pressable, StyleSheet } from "react-native";

import { Kicker, serifFamily } from "@/components/type";

const SearchButton = () => (
  <Pressable
    accessibilityRole="button"
    accessibilityLabel="Search"
    hitSlop={8}
    onPress={() => router.push("/search")}
    className="px-4 py-2 active:opacity-60"
  >
    <Kicker className="text-foreground">Search</Kicker>
  </Pressable>
);

const GuideButton = () => (
  <Pressable
    accessibilityRole="button"
    accessibilityLabel="How to read World Ledger"
    hitSlop={8}
    onPress={() => router.push("/method")}
    className="px-4 py-2 active:opacity-60"
  >
    <Kicker className="text-foreground">Guide</Kicker>
  </Pressable>
);

const renderSearch = () => <SearchButton />;
const renderGuide = () => <GuideButton />;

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
      <Tabs.Screen
        name="index"
        options={{ title: "Stream", headerLeft: renderGuide }}
      />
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
