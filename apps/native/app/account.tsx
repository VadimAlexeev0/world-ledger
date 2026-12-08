import { router } from "expo-router";
import { View } from "react-native";

import { ThemeToggle } from "@/components/theme-toggle";
import { Txt } from "@/components/txt";
import { authClient } from "@/lib/auth-client";
import { PressRow, Rows } from "@/reading/detail";
import { Button, Scroll } from "@/reading/page";
import { queryClient } from "@/utils/orpc";

// The signed-in reader's own screen: who they are, the theme, and signing out. Reading itself
// needs no account (product.md §3.12).

const signOut = async () => {
  await authClient.signOut();
  queryClient.clear();
  router.back();
};

const Account = () => {
  const { data: session } = authClient.useSession();
  const user = session?.user;
  return (
    <Scroll>
      <Txt t="title-1">{user?.name ?? ""}</Txt>
      <Txt t="callout" color="rd-ink-3" style={{ marginTop: 4 }}>
        {user?.email ?? ""}
      </Txt>
      <View style={{ marginTop: 32 }}>
        <Rows>
          <PressRow
            label="How verification works"
            onPress={() => router.push("/method")}
          >
            <View className="flex-row items-center justify-between py-2">
              <Txt t="callout">How verification works</Txt>
              <Txt t="callout" color="rd-ink-3">
                →
              </Txt>
            </View>
          </PressRow>
          <View className="min-h-12 flex-row items-center justify-between py-2">
            <Txt t="callout">Theme</Txt>
            <ThemeToggle />
          </View>
        </Rows>
      </View>
      <View style={{ marginTop: 40 }}>
        <Button label="Sign out" onPress={signOut} />
      </View>
    </Scroll>
  );
};

export default Account;
