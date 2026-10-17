import { Stack } from "expo-router";

import { LinkRow } from "@/components/link-row";
import { Centered } from "@/components/screen";
import { Mono, Serif } from "@/components/type";

const NotFoundScreen = () => (
  <>
    <Stack.Screen options={{ title: "Not found" }} />
    <Centered>
      <Serif className="text-2xl">Not in the ledger</Serif>
      <LinkRow href="/" label="Back to the stream">
        <Mono className="text-foreground tracking-widest uppercase underline">
          Stream
        </Mono>
      </LinkRow>
    </Centered>
  </>
);

export default NotFoundScreen;
