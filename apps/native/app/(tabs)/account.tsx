import { Pressable, View } from "react-native";

import { LinkRow } from "@/components/link-row";
import { Screen } from "@/components/screen";
import { ThemeToggle } from "@/components/theme-toggle";
import { Body, Kicker, Mono, Rule, Section, Serif } from "@/components/type";
import { authClient } from "@/lib/auth-client";
import { queryClient } from "@/utils/orpc";

const signOut = async () => {
  await authClient.signOut();
  queryClient.clear();
};

const Account = () => {
  const { data: session } = authClient.useSession();
  const user = session?.user;

  return (
    <Screen>
      <Serif className="text-3xl">{user?.name}</Serif>
      <Mono className="mt-1 text-sm">{user?.email}</Mono>
      <Section title="Reading">
        <LinkRow href="/method" label="How to read World Ledger">
          <View className="min-h-12 flex-row items-center justify-between py-3">
            <Body>How to read World Ledger</Body>
            <Body className="text-muted">→</Body>
          </View>
        </LinkRow>
        <Rule />
      </Section>
      <Section title="Appearance">
        <View className="min-h-12 flex-row items-center justify-between py-3">
          <Body>Theme</Body>
          <ThemeToggle />
        </View>
        <Rule />
      </Section>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Sign out"
        onPress={signOut}
        className="border-foreground mt-10 items-center rounded-sm border py-3 active:opacity-60"
      >
        <Kicker className="text-foreground">Sign out</Kicker>
      </Pressable>
    </Screen>
  );
};

export default Account;
