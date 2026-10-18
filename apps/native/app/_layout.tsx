import "@/global.css";
import { QueryClientProvider } from "@tanstack/react-query";
import { SplashScreen, Stack } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { HeroUINativeProvider, useThemeColor } from "heroui-native";
import { useEffect } from "react";
import { GestureHandlerRootView } from "react-native-gesture-handler";
import { KeyboardProvider } from "react-native-keyboard-controller";

import { serifFamily } from "@/components/type";
import { AppThemeProvider, useAppTheme } from "@/contexts/app-theme-context";
import { useFeed } from "@/hooks/use-feed";
import { authClient } from "@/lib/auth-client";
import { queryClient } from "@/utils/orpc";

SplashScreen.preventAutoHideAsync();

const RootStack = () => {
  const { data: session, isPending } = authClient.useSession();
  const signedIn = Boolean(session?.user);
  const foreground = useThemeColor("foreground");
  const background = useThemeColor("background");
  const { isDark } = useAppTheme();
  useFeed(signedIn);

  // Hold the splash until the stored session is read, so the login screen never flashes.
  useEffect(() => {
    if (!isPending) {
      SplashScreen.hideAsync();
    }
  }, [isPending]);

  return (
    <>
      <StatusBar style={isDark ? "light" : "dark"} />
      <Stack
        screenOptions={{
          headerTintColor: foreground,
          headerStyle: { backgroundColor: background },
          headerTitleStyle: { fontFamily: serifFamily, color: foreground },
          headerShadowVisible: false,
          headerBackButtonDisplayMode: "minimal",
          contentStyle: { backgroundColor: background },
        }}
      >
        <Stack.Protected guard={signedIn}>
          <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
          <Stack.Screen name="event/[id]" options={{ title: "Event" }} />
          <Stack.Screen name="claim/[id]" options={{ title: "Claim" }} />
          <Stack.Screen name="thesis/[id]" options={{ title: "Thesis" }} />
          <Stack.Screen name="entity/[id]" options={{ title: "Profile" }} />
          <Stack.Screen name="topic/[slug]" options={{ title: "Topic" }} />
          <Stack.Screen name="search" options={{ title: "Search" }} />
          <Stack.Screen name="method" options={{ title: "How to read" }} />
        </Stack.Protected>
        <Stack.Protected guard={!signedIn}>
          <Stack.Screen name="login" options={{ headerShown: false }} />
        </Stack.Protected>
      </Stack>
    </>
  );
};

const Layout = () => (
  <QueryClientProvider client={queryClient}>
    <GestureHandlerRootView style={{ flex: 1 }}>
      <KeyboardProvider>
        <AppThemeProvider>
          <HeroUINativeProvider>
            <RootStack />
          </HeroUINativeProvider>
        </AppThemeProvider>
      </KeyboardProvider>
    </GestureHandlerRootView>
  </QueryClientProvider>
);

export default Layout;
