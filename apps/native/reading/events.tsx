import { claimByline, formatWhen } from "@world-ledger/views/format";
import { isException } from "@world-ledger/views/standing";
import type { ClaimView } from "@world-ledger/views/views/base";
import type { EventSection } from "@world-ledger/views/views/story";
import { useState } from "react";
import { Pressable, View } from "react-native";

import { Txt } from "@/components/txt";

import { QuietButton, joinParts } from "./detail";
import { StandingGlyph } from "./marks";
import { usePeek } from "./peek";

// An event as a section of its story, as on the web (apps/web/src/reading/events.tsx): when and
// where, the headline, the claims reports led with, the rest folded.

const KEY_CLAIMS = 3;

export const ClaimLine = ({ claim }: { claim: ClaimView }) => {
  const peek = usePeek();
  const loud = isException(claim.standing);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={claim.proposition}
      accessibilityHint="Shows the sources for this claim"
      onPress={() => peek({ type: "claim", id: claim.id })}
      className="flex-row gap-2 py-1 active:opacity-60"
    >
      <View
        style={{
          width: 14,
          height: 22,
          alignItems: "center",
          justifyContent: "center",
        }}
      >
        <StandingGlyph standing={claim.standing} size={loud ? 9 : 6} />
      </View>
      <View style={{ flex: 1, gap: 2 }}>
        <Txt t="callout">{claim.proposition}</Txt>
        <Txt t="footnote" color="rd-ink-3">
          {claimByline(claim)}
        </Txt>
      </View>
    </Pressable>
  );
};

export const EventEntry = ({
  event,
  now,
  onLayout,
}: {
  event: EventSection;
  now: number;
  onLayout?: (y: number) => void;
}) => {
  const [open, setOpen] = useState(false);
  const key = event.claims.filter((c) => c.central).slice(0, KEY_CLAIMS);
  const lead = key.length > 0 ? key : event.claims.slice(0, KEY_CLAIMS);
  const rest = event.claims.filter((c) => !lead.includes(c));
  return (
    <View
      className="gap-2"
      onLayout={onLayout ? (e) => onLayout(e.nativeEvent.layout.y) : undefined}
    >
      <Txt t="footnote" color="rd-ink-3">
        {joinParts([
          formatWhen(event.when, now),
          event.place,
          event.scheduled ? "Scheduled" : null,
        ])}
      </Txt>
      <Txt t="title-3" accessibilityRole="header">
        {event.headline}
      </Txt>
      <View className="gap-1 pt-1">
        {lead.map((c) => (
          <ClaimLine key={c.id} claim={c} />
        ))}
        {open && rest.map((c) => <ClaimLine key={c.id} claim={c} />)}
      </View>
      {rest.length > 0 && !open && (
        <QuietButton
          label={`${rest.length} more ${rest.length === 1 ? "claim" : "claims"}`}
          onPress={() => setOpen(true)}
        />
      )}
    </View>
  );
};
