import { View } from "react-native";

import { Body, Section } from "@/components/type";
import { markerReaderText } from "@/lib/labels";
import type { Marker } from "@/lib/types";

/**
 * Open uncertainty markers (§5.4) in a reader's words: decisions the system made without
 * confidence. Pipeline failures are for admins and stay out.
 */
export const Markers = ({ markers }: { markers: Marker[] }) => {
  const notes = new Set(
    markers.flatMap((marker) => markerReaderText[marker.kind] ?? [])
  );
  if (notes.size === 0) {
    return null;
  }
  return (
    <Section title="Caveats" note="Where the record itself is uncertain.">
      {[...notes].map((text) => (
        <View key={text} className="flex-row gap-3 py-2">
          <Body className="text-muted text-base leading-6">—</Body>
          <Body className="flex-1 text-base leading-6">{text}</Body>
        </View>
      ))}
    </Section>
  );
};
