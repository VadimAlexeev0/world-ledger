import { View } from "react-native";

import { LinkRow } from "@/components/link-row";
import { TrustSummary } from "@/components/trust";
import { Mono, Serif } from "@/components/type";
import { useFamilyLabel } from "@/hooks/use-meta";
import { eventTime, joinMeta, plural } from "@/lib/format";
import type { EventCardData } from "@/lib/types";

export const EventCard = ({
  event,
  meta,
}: {
  event: EventCardData;
  meta?: string;
}) => {
  const familyLabel = useFamilyLabel();
  return (
    <LinkRow href={`/event/${event.id}`} label={`Event: ${event.title}`}>
      <View className="gap-1.5">
        <Serif className="text-lg leading-6">{event.title}</Serif>
        <Mono>
          {joinMeta([
            meta,
            eventTime(event.timeStart, event.timePrecision),
            event.placeName,
            event.country,
            familyLabel(event.family),
          ])}
        </Mono>
        <TrustSummary summary={event.trustSummary} />
        <Mono>
          {joinMeta([
            plural(event.documentCount, "document"),
            plural(event.originGroupCount, "origin"),
            event.impact === "low" ? null : `${event.impact} impact`,
          ])}
        </Mono>
      </View>
    </LinkRow>
  );
};
