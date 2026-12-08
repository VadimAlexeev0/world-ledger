import { claimParties, quoted, sourceNames } from "@world-ledger/views/format";
import { isException, standingNames } from "@world-ledger/views/standing";
import type { Standing } from "@world-ledger/views/standing";
import type { ClaimView, Evidence } from "@world-ledger/views/views/base";
import { blocName } from "@world-ledger/views/vocabulary";
import * as WebBrowser from "expo-web-browser";
import { useState } from "react";
import type { ReactNode } from "react";
import { Pressable, View } from "react-native";

import { Txt } from "@/components/txt";
import { TOUCH, useColors } from "@/lib/theme";

import { STANDING_TEXT, StandingGlyph } from "./marks";

// The small parts every record is told with (design.md §6), as on the web (reading/detail.tsx).

export const SEPARATOR = " · ";

export const joinParts = (
  parts: readonly (string | null | undefined)[]
): string => parts.filter(Boolean).join(SEPARATOR);

/** A line of facts led by the standing glyph; the standing is spelled out when it is an exception. */
export const MetaLine = ({
  standing,
  parts,
}: {
  standing: Standing;
  parts: readonly (string | null | undefined)[];
}) => {
  const spelled = isException(standing);
  const text = joinParts(parts);
  return (
    <View className="mt-1 flex-row items-start gap-1.5">
      <View className="pt-[5px]">
        <StandingGlyph standing={standing} size={8} />
      </View>
      <Txt t="footnote" color="rd-ink-3" style={{ flex: 1 }}>
        {spelled && (
          <Txt t="footnote" color={STANDING_TEXT[standing]}>
            {standingNames[standing]}
            {text ? SEPARATOR : ""}
          </Txt>
        )}
        {text}
      </Txt>
    </View>
  );
};

export const ClaimMeta = ({ claim }: { claim: ClaimView }) => (
  <MetaLine
    standing={claim.standing}
    parts={[
      claimParties(claim).join(", "),
      sourceNames(claim.sources, 2),
      claim.deniers.length > 0
        ? `denied by ${claim.deniers.map((d) => d.label).join(", ")}`
        : null,
    ]}
  />
);

/** A small action written in the footnote's grey, with room enough for a finger around it. */
export const QuietButton = ({
  label,
  onPress,
  kind = "button",
}: {
  label: string;
  onPress: () => void;
  kind?: "button" | "link";
}) => (
  <Pressable
    accessibilityRole={kind}
    accessibilityLabel={label}
    onPress={onPress}
    hitSlop={{ top: 12, bottom: 12, left: 6, right: 6 }}
    className="active:opacity-50"
  >
    <Txt
      t="footnote"
      color={kind === "link" ? "rd-accent" : "rd-ink-2"}
      weight={500}
    >
      {label}
    </Txt>
  </Pressable>
);

/** One source's words, set off by a rule, with where they appeared and a way to the article. */
export const QuoteLine = ({
  evidence,
  showSpeaker = true,
}: {
  evidence: Evidence;
  showSpeaker?: boolean;
}) => {
  const colors = useColors();
  const [original, setOriginal] = useState(false);
  const outlet = evidence.source.name;
  const speaker =
    showSpeaker && evidence.party.label !== outlet
      ? evidence.party.label
      : null;
  const showOriginal = original || !evidence.translation;
  return (
    <View
      style={{
        borderLeftWidth: 2,
        borderLeftColor: colors["rd-hair-2"],
        paddingLeft: 14,
      }}
    >
      <Txt t="callout" color="rd-ink-2">
        {quoted(
          showOriginal
            ? evidence.quote
            : (evidence.translation ?? evidence.quote)
        )}
      </Txt>
      <View className="mt-1.5 flex-row flex-wrap items-center">
        <Txt t="footnote" color="rd-ink-3">
          {joinParts([speaker, `${outlet}, ${blocName(evidence.source.bloc)}`])}
          {SEPARATOR}
        </Txt>
        {evidence.translation && (
          <QuietButton
            label={showOriginal ? "Translation" : "Original"}
            onPress={() => setOriginal((v) => !v)}
          />
        )}
        {evidence.translation && (
          <Txt t="footnote" color="rd-ink-3">
            {SEPARATOR}
          </Txt>
        )}
        <QuietButton
          label="Source ↗"
          onPress={() => WebBrowser.openBrowserAsync(evidence.url)}
          kind="link"
        />
      </View>
    </View>
  );
};

/** A claim told in full: its proposition, who stands where, and the cited words. */
export const ClaimBlock = ({
  claim,
  quotes = 1,
}: {
  claim: ClaimView;
  quotes?: number;
}) => (
  <View className="gap-2 py-3">
    <Txt t="callout" weight={500}>
      {claim.proposition}
    </Txt>
    <ClaimMeta claim={claim} />
    {claim.evidence.slice(0, quotes).map((e) => (
      <QuoteLine key={e.assertionId} evidence={e} />
    ))}
  </View>
);

/** Rows divided by a hairline. */
export const Rows = ({ children }: { children: ReactNode }) => {
  const colors = useColors();
  const items = Array.isArray(children) ? children.filter(Boolean) : [children];
  return (
    <View>
      {items.map((child, i) => (
        <View
          // Rows are positional: they come and go together.
          // oxlint-disable-next-line react/no-array-index-key
          key={i}
          style={
            i > 0
              ? { borderTopWidth: 0.5, borderTopColor: colors["rd-hair-2"] }
              : null
          }
        >
          {child}
        </View>
      ))}
    </View>
  );
};

/** A section label in the reader's grey. */
export const Eyebrow = ({ children }: { children: ReactNode }) => (
  <Txt t="label" color="rd-ink-3">
    {children}
  </Txt>
);

/** A whole row a finger can press. */
export const PressRow = ({
  label,
  onPress,
  children,
}: {
  label: string;
  onPress: () => void;
  children: ReactNode;
}) => (
  <Pressable
    accessibilityRole="link"
    accessibilityLabel={label}
    onPress={onPress}
    style={{ minHeight: TOUCH, justifyContent: "center" }}
    className="active:opacity-60"
  >
    {children}
  </Pressable>
);
