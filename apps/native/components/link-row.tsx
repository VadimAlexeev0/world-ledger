import { router } from "expo-router";
import type { Href } from "expo-router";
import * as WebBrowser from "expo-web-browser";
import type { ReactNode } from "react";
import { Pressable, View } from "react-native";

import { Body, Mono } from "@/components/type";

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

/** Opens an original article or other page outside the app. */
export const ExternalLink = ({
  url,
  label,
  children,
}: {
  url: string;
  label: string;
  children: ReactNode;
}) => (
  <Pressable
    accessibilityRole="link"
    accessibilityLabel={label}
    accessibilityHint="Opens in the browser"
    hitSlop={6}
    onPress={() => WebBrowser.openBrowserAsync(url)}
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
    <View className="border-border min-h-9 flex-row items-center gap-1.5 rounded-full border px-3 py-1.5">
      <Body className="text-sm leading-5">{label}</Body>
      {detail ? <Mono className="text-[10px]">{detail}</Mono> : null}
    </View>
  </LinkRow>
);

export const ChipRow = ({ children }: { children: ReactNode }) => (
  <View className="flex-row flex-wrap gap-2 pt-3">{children}</View>
);
