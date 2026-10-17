import { View } from "react-native";

import { Body, Mono, Section } from "@/components/type";
import { humanize, joinMeta } from "@/lib/format";
import type { Marker } from "@/lib/types";

/** Open uncertainty markers (§5.4): decisions the system made without confidence. */
export const Markers = ({
  markers,
  targetOf,
}: {
  markers: Marker[];
  targetOf?: (marker: Marker) => string | null;
}) => {
  if (markers.length === 0) {
    return null;
  }
  return (
    <Section title="Uncertainty">
      {markers.map((marker) => (
        <View key={marker.id} className="gap-0.5 py-3">
          <Mono className="tracking-wider uppercase">
            {joinMeta([humanize(marker.kind), targetOf?.(marker)])}
          </Mono>
          <Body className="text-sm leading-5">{marker.message}</Body>
        </View>
      ))}
    </Section>
  );
};
