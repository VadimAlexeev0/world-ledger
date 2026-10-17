import { View } from "react-native";

import { Body, Mono, Section } from "@/components/type";
import { humanize } from "@/lib/format";

interface Marker {
  id: string;
  kind: string;
  message: string;
}

/** Open uncertainty markers (§5.4): decisions the system made without confidence. */
export const Markers = ({ markers }: { markers: Marker[] }) => {
  if (markers.length === 0) {
    return null;
  }
  return (
    <Section title="Uncertainty">
      {markers.map((marker) => (
        <View key={marker.id} className="gap-0.5 py-3">
          <Mono className="tracking-wider uppercase">
            {humanize(marker.kind)}
          </Mono>
          <Body className="text-sm leading-5">{marker.message}</Body>
        </View>
      ))}
    </Section>
  );
};
