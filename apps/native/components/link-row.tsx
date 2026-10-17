import { router } from "expo-router";
import type { Href } from "expo-router";
import type { ReactNode } from "react";
import { Pressable, View } from "react-native";

import { Mono } from "@/components/type";

/** A tappable block that navigates; the whole area is the target. */
export const LinkRow = ({
  href,
  label,
  children,
}: {
  href: Href;
  label: string;
  children: ReactNode;
}) => (
  <Pressable
    accessibilityRole="link"
    accessibilityLabel={label}
    onPress={() => router.push(href)}
    className="active:opacity-60"
  >
    {children}
  </Pressable>
);

/** A small bordered chip linking to an entity, topic or event. */
export const LinkChip = ({
  href,
  label,
  detail,
}: {
  href: Href;
  label: string;
  detail?: string;
}) => (
  <LinkRow href={href} label={detail ? `${label}, ${detail}` : label}>
    <View className="border-border flex-row items-baseline gap-1.5 rounded-sm border px-2 py-1">
      <Mono className="text-foreground">{label}</Mono>
      {detail ? <Mono className="text-[10px]">{detail}</Mono> : null}
    </View>
  </LinkRow>
);

export const ChipRow = ({ children }: { children: ReactNode }) => (
  <View className="flex-row flex-wrap gap-2 pt-3">{children}</View>
);
