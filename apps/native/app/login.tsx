import { useState } from "react";
import { Pressable, View } from "react-native";
import { KeyboardAwareScrollView } from "react-native-keyboard-controller";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { SignIn } from "@/components/sign-in";
import { SignUp } from "@/components/sign-up";
import { ThemeToggle } from "@/components/theme-toggle";
import { Txt } from "@/components/txt";
import { useColors } from "@/lib/theme";

type Mode = "sign-in" | "sign-up";

const modes: { id: Mode; label: string }[] = [
  { id: "sign-in", label: "Sign in" },
  { id: "sign-up", label: "Create account" },
];

const Login = () => {
  const [mode, setMode] = useState<Mode>("sign-in");
  const insets = useSafeAreaInsets();
  const colors = useColors();

  return (
    <KeyboardAwareScrollView
      style={{ flex: 1, backgroundColor: colors["rd-bg"] }}
      contentContainerStyle={{
        flexGrow: 1,
        justifyContent: "center",
        padding: 24,
        paddingTop: insets.top + 24,
        paddingBottom: insets.bottom + 24,
      }}
      keyboardShouldPersistTaps="handled"
    >
      <View className="absolute right-4" style={{ top: insets.top + 8 }}>
        <ThemeToggle />
      </View>
      <Txt t="title-1" accessibilityRole="header">
        World Ledger
      </Txt>
      <Txt t="callout" color="rd-ink-2" style={{ marginTop: 6 }}>
        Reading needs no account. Signing in keeps the ledger live on this
        phone.
      </Txt>
      <View style={{ height: 24 }} />
      <View accessibilityRole="tablist" className="mb-6 flex-row gap-6">
        {modes.map((entry) => {
          const selected = entry.id === mode;
          return (
            <Pressable
              key={entry.id}
              accessibilityRole="tab"
              accessibilityLabel={entry.label}
              accessibilityState={{ selected }}
              onPress={() => setMode(entry.id)}
              style={{
                paddingBottom: 4,
                borderBottomWidth: selected ? 2 : 0,
                borderBottomColor: colors["rd-ink"],
              }}
            >
              <Txt t="headline" color={selected ? "rd-ink" : "rd-ink-3"}>
                {entry.label}
              </Txt>
            </Pressable>
          );
        })}
      </View>
      {mode === "sign-in" ? (
        <SignIn />
      ) : (
        <SignUp onSignedUp={() => setMode("sign-in")} />
      )}
    </KeyboardAwareScrollView>
  );
};

export default Login;
