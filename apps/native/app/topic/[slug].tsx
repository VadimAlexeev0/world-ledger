import { useQuery } from "@tanstack/react-query";
import { useLocalSearchParams } from "expo-router";
import { Text, View } from "react-native";

import { BlocMap } from "@/components/coverage";
import { EventCard } from "@/components/event-card";
import { InStream } from "@/components/in-stream";
import { ChipRow, LinkChip, LinkRow } from "@/components/link-row";
import { Empty, Failed, Loading, Screen } from "@/components/screen";
import { Body, Kicker, Rule, Section, Serif } from "@/components/type";
import {
  joinMeta,
  monthHeading,
  monthKey,
  plural,
  shortDate,
} from "@/lib/format";
import { blocName, linkPhrase, sortBlocs } from "@/lib/labels";
import type { EventCardData, TopicLink, TopicPage } from "@/lib/types";
import { orpc } from "@/utils/orpc";

const LATEST = 5;
const LINKS_SHOWN = 2;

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

interface Story {
  roots: EventCardData[];
  parts: Map<string, EventCardData[]>;
  answers: Map<string, { link: TopicLink; other: EventCardData }[]>;
}

/**
 * The topic's events as one story: each part nested under the happening it belongs to, in the
 * order it happened, and each event with the events it answers (a response, a retaliation).
 */
const storyOf = (events: EventCardData[], links: TopicLink[]): Story => {
  const byId = new Map(events.map((e) => [e.id, e]));
  const parentOf = new Map<string, string>();
  for (const l of links) {
    if (
      l.type === "part_of" &&
      l.fromEventId !== l.toEventId &&
      byId.has(l.toEventId) &&
      !parentOf.has(l.fromEventId)
    ) {
      parentOf.set(l.fromEventId, l.toEventId);
    }
  }
  // A cycle of parts would hide its events: the link that closes it is dropped.
  for (const id of parentOf.keys()) {
    const seen = new Set([id]);
    let up = parentOf.get(id);
    while (up && !seen.has(up)) {
      seen.add(up);
      up = parentOf.get(up);
    }
    if (up === id) {
      parentOf.delete(id);
    }
  }
  const parts = new Map<string, EventCardData[]>();
  for (const event of events.toReversed()) {
    const parent = parentOf.get(event.id);
    if (parent) {
      const list = parts.get(parent) ?? [];
      list.push(event);
      parts.set(parent, list);
    }
  }
  const answers = new Map<
    string,
    { link: TopicLink; other: EventCardData }[]
  >();
  for (const link of links) {
    const other = byId.get(link.toEventId);
    if (link.type !== "part_of" && other && link.fromEventId !== other.id) {
      const list = answers.get(link.fromEventId) ?? [];
      list.push({ link, other });
      answers.set(link.fromEventId, list);
    }
  }
  return {
    roots: events.filter((e) => !parentOf.has(e.id)),
    parts,
    answers,
  };
};

/** An event and every part nested under it. */
const storySize = (event: EventCardData, story: Story): number =>
  (story.parts.get(event.id) ?? []).reduce(
    (count, part) => count + storySize(part, story),
    1
  );

/** One event of the story, with what it answers and the parts that make it up. */
const StoryItem = ({
  event,
  story,
}: {
  event: EventCardData;
  story: Story;
}) => {
  const parts = story.parts.get(event.id) ?? [];
  const answers = story.answers.get(event.id) ?? [];
  return (
    <View className="py-3">
      <EventCard event={event} size="compact" />
      {answers.length > 0 ? (
        <View className="mt-1.5">
          {answers.slice(0, LINKS_SHOWN).map(({ link, other }) => {
            const phrase = linkPhrase[link.type].outgoing;
            return (
              <LinkRow
                key={`${link.type}-${other.id}`}
                href={`/event/${other.id}`}
                label={`${phrase} ${other.title}`}
              >
                <Body className="text-muted py-1 text-[13px] leading-5">
                  <Text className="text-[11px] font-semibold tracking-widest uppercase">
                    {phrase}
                  </Text>{" "}
                  <Text className="underline">{other.title}</Text>
                </Body>
              </LinkRow>
            );
          })}
        </View>
      ) : null}
      {parts.length > 0 ? (
        <View
          accessibilityLabel={`Parts of ${event.title}`}
          className="border-border mt-1 ml-1 border-l border-dashed pl-4"
        >
          {parts.map((part, index) => (
            <View key={part.id}>
              {index > 0 ? <Rule /> : null}
              <StoryItem event={part} story={story} />
            </View>
          ))}
        </View>
      ) : null}
    </View>
  );
};

const TopicDetail = ({ data }: { data: TopicPage }) => {
  const { topic, events, entities } = data;
  const story = storyOf(events, data.links);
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

      <Section
        title="Timeline"
        note="Each happening with the parts that make it up, and what it answers."
      >
        {byMonth(story.roots).map((month) => (
          <View key={month.key} className="pt-5">
            <Kicker accessibilityRole="header" className="text-foreground">
              {joinMeta([
                monthHeading(month.date),
                plural(
                  month.events.reduce(
                    (count, event) => count + storySize(event, story),
                    0
                  ),
                  "event"
                ),
              ])}
            </Kicker>
            {month.events.map((event, index) => (
              <View key={event.id}>
                {index > 0 ? <Rule /> : null}
                <StoryItem event={event} story={story} />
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
