import { useState } from "react";
import { Pressable, View } from "react-native";
import { KeyboardAwareScrollView } from "react-native-keyboard-controller";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { SignIn } from "@/components/sign-in";
import { SignUp } from "@/components/sign-up";
import { ThemeToggle } from "@/components/theme-toggle";
import { Mono, Rule, Serif } from "@/components/type";

type Mode = "sign-in" | "sign-up";

const modes: { id: Mode; label: string }[] = [
  { id: "sign-in", label: "Sign in" },
  { id: "sign-up", label: "Create account" },
];

const Login = () => {
  const [mode, setMode] = useState<Mode>("sign-in");
  const insets = useSafeAreaInsets();

  return (
    <KeyboardAwareScrollView
      className="bg-background flex-1"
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
      <Serif accessibilityRole="header" className="text-4xl">
        World Ledger
      </Serif>
      <Rule className="mt-4 mb-6" />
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
              className={selected ? "border-foreground border-b pb-1" : "pb-1"}
            >
              <Mono
                className={
                  selected
                    ? "text-foreground tracking-widest uppercase"
                    : "tracking-widest uppercase"
                }
              >
                {entry.label}
              </Mono>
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
