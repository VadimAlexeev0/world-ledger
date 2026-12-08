import { Stack, router } from "expo-router";

import { Txt } from "@/components/txt";
import { Button, Centered } from "@/reading/page";

const NotFoundScreen = () => (
  <>
    <Stack.Screen options={{ title: "Not found" }} />
    <Centered>
      <Txt t="title-3">Not found</Txt>
      <Txt t="callout" color="rd-ink-2">
        There is no page here.
      </Txt>
      <Button label="Back to Today" onPress={() => router.replace("/")} />
    </Centered>
  </>
);

export default NotFoundScreen;
