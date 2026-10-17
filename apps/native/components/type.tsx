import { cn } from "heroui-native";
import type { ReactNode } from "react";
import { Platform, StyleSheet, Text, View } from "react-native";
import type { TextProps } from "react-native";

export const serifFamily = Platform.select({
  ios: "Georgia",
  android: "serif",
  default: "Georgia, 'Times New Roman', serif",
});

export const monoFamily = Platform.select({
  ios: "Menlo",
  android: "monospace",
  default: "ui-monospace, Menlo, monospace",
});

const fonts = StyleSheet.create({
  mono: { fontFamily: monoFamily },
  serif: { fontFamily: serifFamily },
});

type Props = TextProps & { className?: string };

/** Editorial headline type. */
export const Serif = ({ className, style, ...props }: Props) => (
  <Text
    className={cn("text-foreground", className)}
    style={[fonts.serif, style]}
    {...props}
  />
);

/** Metadata: times, counts, codes. */
export const Mono = ({ className, style, ...props }: Props) => (
  <Text
    className={cn("text-muted text-xs", className)}
    style={[fonts.mono, style]}
    {...props}
  />
);

export const Body = ({ className, ...props }: Props) => (
  <Text
    className={cn("text-foreground text-base leading-6", className)}
    {...props}
  />
);

export const Rule = ({ className }: { className?: string }) => (
  <View
    className={cn("bg-separator", className)}
    style={{ height: StyleSheet.hairlineWidth }}
  />
);

/** Section heading: small mono capitals over a hairline. */
export const Section = ({
  title,
  className,
  children,
}: {
  title: string;
  className?: string;
  children: ReactNode;
}) => (
  <View className={cn("mt-8", className)}>
    <Mono
      accessibilityRole="header"
      className="text-foreground mb-2 tracking-widest uppercase"
    >
      {title}
    </Mono>
    <Rule />
    {children}
  </View>
);
