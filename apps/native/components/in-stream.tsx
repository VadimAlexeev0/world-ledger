import { router } from "expo-router";
import { Pressable } from "react-native";

import { Mono } from "@/components/type";

/** Opens the stream scoped to one entity or topic; the stream shows the scope and clears it. */
export const InStream = ({
  scope,
  entityId,
  topicId,
}: {
  scope: string;
  entityId?: string;
  topicId?: string;
}) => (
  <Pressable
    accessibilityRole="link"
    accessibilityLabel={`${scope} in stream`}
    hitSlop={8}
    onPress={() =>
      router.dismissTo({ pathname: "/", params: { scope, entityId, topicId } })
    }
    className="active:opacity-60"
  >
    <Mono className="text-foreground tracking-wider uppercase underline">
      In stream
    </Mono>
  </Pressable>
);
