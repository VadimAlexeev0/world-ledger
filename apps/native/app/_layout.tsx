import "@/global.css";
import { useFonts } from "@expo-google-fonts/inter";
import { QueryClientProvider } from "@tanstack/react-query";
import { SplashScreen, Stack } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { HeroUINativeProvider } from "heroui-native";
import { useEffect } from "react";
import { GestureHandlerRootView } from "react-native-gesture-handler";
import { KeyboardProvider } from "react-native-keyboard-controller";

import { AppThemeProvider, useAppTheme } from "@/contexts/app-theme-context";
import { useFeed } from "@/hooks/use-feed";
import { authClient } from "@/lib/auth-client";
import { fonts, type, useColors } from "@/lib/theme";
import { PeekProvider } from "@/reading/peek";
import { queryClient } from "@/utils/orpc";

SplashScreen.preventAutoHideAsync();

// Reading needs no account (product.md §3.12: the console and owner tools ask for one, the record
// does not). Signing in only adds the account screen.

const RootStack = () => {
  const { data: session, isPending } = authClient.useSession();
  const signedIn = Boolean(session?.user);
  const colors = useColors();
  const { isDark } = useAppTheme();
  const [fontsLoaded, fontError] = useFonts(fonts);
  // Live pings are for signed-in readers: a reader with no account holds no socket
  // (apps/server/src/index.ts). Everyone else pulls to refresh.
  useFeed(signedIn);

  // Hold the splash until the session is read and Inter is in, so nothing redraws on first paint.
  const ready = !isPending && (fontsLoaded || fontError !== null);
  useEffect(() => {
    if (ready) {
      SplashScreen.hideAsync();
    }
  }, [ready]);

  if (!ready) {
    return null;
  }

  return (
    <>
      <StatusBar style={isDark ? "light" : "dark"} />
      <Stack
        screenOptions={{
          headerTintColor: colors["rd-accent"],
          headerStyle: { backgroundColor: colors["rd-bg"] },
          headerTitleStyle: {
            fontFamily: type.headline.fontFamily,
            color: colors["rd-ink"],
          },
          headerShadowVisible: false,
          headerBackButtonDisplayMode: "minimal",
          contentStyle: { backgroundColor: colors["rd-bg"] },
        }}
      >
        <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
        <Stack.Screen name="stories/[id]" options={{ title: "" }} />
        <Stack.Screen name="entities/[id]" options={{ title: "" }} />
        <Stack.Screen name="topics/[id]" options={{ title: "" }} />
        <Stack.Screen name="method" options={{ title: "How to read it" }} />
        <Stack.Protected guard={signedIn}>
          <Stack.Screen name="account" options={{ title: "Account" }} />
        </Stack.Protected>
        <Stack.Protected guard={!signedIn}>
          <Stack.Screen
            name="login"
            options={{ title: "Sign in", presentation: "modal" }}
          />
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
            <PeekProvider>
              <RootStack />
            </PeekProvider>
          </HeroUINativeProvider>
        </AppThemeProvider>
      </KeyboardProvider>
    </GestureHandlerRootView>
  </QueryClientProvider>
);

export default Layout;
