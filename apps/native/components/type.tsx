import { cn } from "heroui-native";
import type { ReactNode } from "react";
import { Platform, StyleSheet, Text, View } from "react-native";
import type { TextProps } from "react-native";

export const serifFamily = Platform.select({
  ios: "Georgia",
  android: "serif",
  default: "Georgia, 'Times New Roman', serif",
});

const monoFamily = Platform.select({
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

/** Small spaced capitals: kickers, labels, group names. */
export const Kicker = ({ className, ...props }: Props) => (
  <Text
    className={cn(
      "text-muted text-[11px] font-semibold tracking-widest uppercase",
      className
    )}
    {...props}
  />
);

export const Rule = ({ className }: { className?: string }) => (
  <View
    className={cn("bg-separator", className)}
    style={{ height: StyleSheet.hairlineWidth }}
  />
);

/** Section: a prominent serif title and an optional note, set apart by space rather than rules. */
export const Section = ({
  title,
  note,
  className,
  children,
}: {
  title: string;
  note?: string;
  className?: string;
  children: ReactNode;
}) => (
  <View className={cn("mt-12", className)}>
    <Serif
      accessibilityRole="header"
      className="text-[22px] leading-7 font-semibold"
    >
      {title}
    </Serif>
    {note ? (
      <Body className="text-muted mt-1 text-sm leading-5">{note}</Body>
    ) : null}
    <View className="h-2" />
    {children}
  </View>
);
