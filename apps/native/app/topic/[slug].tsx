import { useQuery } from "@tanstack/react-query";
import { useLocalSearchParams } from "expo-router";
import { View } from "react-native";

import { BlocMap } from "@/components/coverage";
import { EventCard } from "@/components/event-card";
import { InStream } from "@/components/in-stream";
import { ChipRow, LinkChip } from "@/components/link-row";
import { Empty, Failed, Loading, Screen } from "@/components/screen";
import { Body, Kicker, Rule, Section, Serif } from "@/components/type";
import {
  joinMeta,
  monthHeading,
  monthKey,
  plural,
  shortDate,
} from "@/lib/format";
import { blocName, sortBlocs } from "@/lib/labels";
import type { EventCardData, TopicPage } from "@/lib/types";
import { orpc } from "@/utils/orpc";

const LATEST = 5;

const byMonth = (events: EventCardData[]) => {
  const months: { key: string; date: Date; events: EventCardData[] }[] = [];
  for (const event of events) {
    const key = monthKey(event.timeStart);
    let month = months.at(-1);
    if (month?.key !== key) {
      month = { key, date: event.timeStart, events: [] };
      months.push(month);
    }
    month.events.push(event);
  }
  return months;
};

const TopicDetail = ({ data }: { data: TopicPage }) => {
  const { topic, events, entities } = data;
  const times = events.map((e) => e.timeStart.getTime());
  const blocs = sortBlocs(events.flatMap((e) => e.blocs));
  const latest = events
    .filter((e) => e.lastMaterialAt)
    .toSorted(
      (a, b) =>
        (b.lastMaterialAt?.getTime() ?? 0) - (a.lastMaterialAt?.getTime() ?? 0)
    )
    .slice(0, LATEST);
  const span =
    times.length > 0
      ? [shortDate(Math.min(...times)), shortDate(Math.max(...times))]
      : [];

  return (
    <>
      <Kicker>Topic</Kicker>
      <Serif
        accessibilityRole="header"
        className="mt-2 text-[30px] leading-9 font-semibold"
      >
        {topic.name}
      </Serif>
      {span.length > 0 ? (
        <Body className="text-muted mt-2 text-sm leading-5">
          {span[0] === span[1] ? span[0] : `${span[0]} – ${span[1]}`}
        </Body>
      ) : null}
      <View className="mt-3 gap-2">
        <Body className="text-sm leading-5">
          {joinMeta([
            plural(events.length, "event"),
            blocs.length > 0
              ? `reported from ${plural(blocs.length, "bloc")}`
              : null,
          ])}
        </Body>
        {blocs.length > 0 ? (
          <View className="flex-row flex-wrap items-center gap-2">
            <BlocMap blocs={blocs} />
            <Body className="text-muted text-xs leading-4">
              {blocs.map(blocName).join(", ")}
            </Body>
          </View>
        ) : null}
        <View className="flex-row">
          <InStream scope={topic.name} topicId={topic.id} />
        </View>
      </View>

      {entities.length > 0 ? (
        <Section
          title="Key actors"
          note="Who appears most across this topic's events."
        >
          <ChipRow>
            {entities.map((entity) => (
              <LinkChip
                key={entity.id}
                href={`/entity/${entity.id}`}
                label={entity.name}
                detail={plural(entity.events, "event")}
              />
            ))}
          </ChipRow>
        </Section>
      ) : null}

      {latest.length > 0 ? (
        <Section title="Latest developments">
          {latest.map((event, index) => (
            <View key={event.id}>
              {index > 0 ? <Rule /> : null}
              <View className="py-4">
                <EventCard event={event} />
              </View>
            </View>
          ))}
        </Section>
      ) : null}

      <Section title="Timeline">
        {byMonth(events).map((month) => (
          <View key={month.key} className="pt-5">
            <Kicker accessibilityRole="header" className="text-foreground">
              {joinMeta([
                monthHeading(month.date),
                plural(month.events.length, "event"),
              ])}
            </Kicker>
            {month.events.map((event, index) => (
              <View key={event.id}>
                {index > 0 ? <Rule /> : null}
                <View className="py-3">
                  <EventCard event={event} size="compact" />
                </View>
              </View>
            ))}
          </View>
        ))}
        {events.length === 0 ? <Empty>No events yet</Empty> : null}
      </Section>
    </>
  );
};

const TopicScreen = () => {
  const { slug } = useLocalSearchParams<{ slug: string }>();
  const query = useQuery(orpc.ledger.topic.queryOptions({ input: { slug } }));

  if (query.isPending) {
    return <Loading />;
  }
  if (query.isError) {
    return <Failed error={query.error} retry={query.refetch} />;
  }
  return (
    <Screen refetch={query.refetch}>
      <TopicDetail data={query.data} />
    </Screen>
  );
};

export default TopicScreen;
