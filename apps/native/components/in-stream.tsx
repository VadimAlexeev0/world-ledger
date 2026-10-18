import { router } from "expo-router";
import { Pressable } from "react-native";

import { Body } from "@/components/type";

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
    className="py-1 active:opacity-60"
  >
    <Body className="text-[13px] leading-5 underline">See in the stream</Body>
  </Pressable>
);
