import type { ReactNode } from "react";
import { Text, View } from "react-native";

import { BlocStrip } from "@/components/coverage";
import { LinkRow } from "@/components/link-row";
import { TrustMark, useTrustColor } from "@/components/trust";
import { Body, Kicker, Serif } from "@/components/type";
import { useFamilyLabel } from "@/hooks/use-meta";
import { eventTime, joinMeta, placeOf, plural } from "@/lib/format";
import type { EventCardData } from "@/lib/types";

type Impact = EventCardData["impact"];

/** Only high and critical impact are called out; the rest is the ordinary run of news. */
export const impactText = (impact: Impact): string | null => {
  if (impact === "critical") {
    return "Critical";
  }
  return impact === "high" ? "High impact" : null;
};

/** Time · place · impact, impact in ink. */
export const MetaLine = ({
  time,
  place,
  impact,
  after,
}: {
  time: string | null;
  place: string | null;
  impact: Impact;
  after?: string;
}) => {
  const called = impactText(impact);
  const rest = joinMeta([time, place]);
  return (
    <Body className="text-muted text-[13px] leading-5">
      {rest}
      {called ? (
        <Text className="text-foreground font-semibold">
          {rest ? ` · ${called}` : called}
        </Text>
      ) : null}
      {after ? ` · ${after}` : null}
    </Body>
  );
};

/** Disputes are what a reader most needs to know before trusting a headline; the rest waits for the page. */
const DisputeNote = ({ event }: { event: EventCardData }) => {
  const contested = event.trustSummary?.contested ?? 0;
  const color = useTrustColor("contested");
  if (contested === 0) {
    return null;
  }
  return (
    <View className="flex-row items-center gap-1.5">
      <TrustMark label="contested" />
      <Body className="text-[13px] leading-5" style={{ color }}>
        {plural(contested, "disputed claim")}
      </Body>
    </View>
  );
};

const titleSize = {
  lead: "text-[26px] leading-8 font-semibold",
  default: "text-[19px] leading-[26px] font-semibold",
  compact: "text-[17px] leading-6 font-semibold",
} as const;

/** An event in a list: kicker, headline, one meta line, then how widely it is reported and whether it is disputed. */
export const EventCard = ({
  event,
  size = "default",
  kicker,
  time,
  after,
  showSummary = false,
  children,
}: {
  event: EventCardData;
  size?: keyof typeof titleSize;
  /** Follows the family in the kicker, e.g. "New event". */
  kicker?: string;
  /** Replaces the event's own time, e.g. with the time of the update. */
  time?: string;
  /** Ends the meta line, e.g. the number of updates. */
  after?: string;
  showSummary?: boolean;
  /** Shown above the coverage, e.g. the latest developments. */
  children?: ReactNode;
}) => {
  const familyLabel = useFamilyLabel();
  return (
    <LinkRow
      href={`/event/${event.id}`}
      label={`${event.title}. ${plural(event.originGroupCount, "independent source")}`}
    >
      <View className="gap-1.5">
        <Kicker>{joinMeta([familyLabel(event.family), kicker])}</Kicker>
        <Serif className={titleSize[size]}>{event.title}</Serif>
        {showSummary ? (
          <Body className="text-muted text-base leading-6" numberOfLines={3}>
            {event.summary}
          </Body>
        ) : null}
        <MetaLine
          time={time ?? eventTime(event.timeStart, event.timePrecision)}
          place={placeOf(event)}
          impact={event.impact}
          after={after}
        />
        {children}
        <View className="flex-row flex-wrap items-center gap-x-4 gap-y-1">
          <BlocStrip blocs={event.blocs} sources={event.originGroupCount} />
          <DisputeNote event={event} />
        </View>
      </View>
    </LinkRow>
  );
};
