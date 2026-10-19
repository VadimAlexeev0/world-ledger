import { useInfiniteQuery, useQuery } from "@tanstack/react-query";
import { router, useLocalSearchParams } from "expo-router";
import { useState } from "react";
import {
  Pressable,
  RefreshControl,
  SectionList,
  Text,
  View,
} from "react-native";

import { EventCard } from "@/components/event-card";
import { LinkRow } from "@/components/link-row";
import {
  Empty,
  Failed,
  GUTTER,
  Loading,
  PageFooter,
  TextButton,
  usePullToRefresh,
} from "@/components/screen";
import { StreamFilters, isFiltered } from "@/components/stream-filters";
import type { StreamFilter } from "@/components/stream-filters";
import { TrustMark } from "@/components/trust";
import { Body, Kicker, Mono, Rule, Serif } from "@/components/type";
import { clock, dayHeading, eventTime, plural, since } from "@/lib/format";
import { trustLabelNames, updateKindNames } from "@/lib/labels";
import { groupStream, parseLabelChange } from "@/lib/stream";
import type { StreamDay, StreamEntry } from "@/lib/stream";
import type { BriefingItem, EventCardData } from "@/lib/types";
import { orpc } from "@/utils/orpc";

const END_THRESHOLD = 0.5;

const MAX_DEVELOPMENTS = 2;
const COMING_UP_SHOWN = 4;

/** "Now corroborated: X" with the new label's mark, on one line. */
const LabelChange = ({ headline }: { headline: string }) => {
  const { label, text } = parseLabelChange(headline);
  return (
    <View className="flex-row items-center gap-2">
      <TrustMark label={label} />
      <Body
        className="text-muted flex-1 text-[13px] leading-5"
        numberOfLines={1}
      >
        {label ? (
          <Text className="font-semibold">
            Now {trustLabelNames[label].toLowerCase()}:{" "}
          </Text>
        ) : null}
        {text}
      </Body>
    </View>
  );
};

/** A development, set off by a rule in the margin. */
const Development = ({ text, lines }: { text: string; lines?: number }) => (
  <View className="border-separator border-l-2 pl-3">
    <Body className="text-base leading-6" numberOfLines={lines}>
      {text}
    </Body>
  </View>
);

const entryKind = (entry: StreamEntry): string => {
  if (entry.created) {
    return updateKindNames.created;
  }
  return entry.developments.length > 0
    ? updateKindNames.claims
    : updateKindNames.assessment;
};

/**
 * One event's updates of the day as one card: up to two developments and one label change.
 * A new event's founding update restates its headline, so only later developments show.
 */
const StreamRow = ({ entry }: { entry: StreamEntry }) => {
  const developments = entry.developments.filter((d) => d.kind !== "created");
  const [labelChange] = entry.labelChanges;
  const more = developments.length - MAX_DEVELOPMENTS;
  return (
    <View className="py-6">
      <EventCard
        event={entry.event}
        kicker={entryKind(entry)}
        time={clock(entry.latestAt)}
      >
        {developments.length > 0 ? (
          <View className="mt-1 gap-2">
            {developments.slice(0, MAX_DEVELOPMENTS).map((d) => (
              <Development key={d.id} text={d.headline} />
            ))}
            {more > 0 ? (
              <Body className="text-muted text-[13px] leading-5">
                +{plural(more, "more development")}
              </Body>
            ) : null}
          </View>
        ) : null}
        {labelChange ? <LabelChange headline={labelChange.headline} /> : null}
      </EventCard>
    </View>
  );
};

/** The latest development says what is new; a founding update only restates the headline. */
const latestText = (item: BriefingItem): string | null => {
  if (!item.latest || item.latest.kind === "created") {
    return null;
  }
  return item.latest.kind === "assessment"
    ? parseLabelChange(item.latest.headline).text
    : item.latest.headline;
};

const updated = (item: BriefingItem) =>
  item.latest ? `Updated ${since(item.latest.createdAt)}` : undefined;

/** The day's most significant events: the lead with its latest development, the rest as headlines. */
const Briefing = ({ items }: { items: BriefingItem[] }) => {
  const [lead, ...rest] = items;
  if (!lead) {
    return null;
  }
  const leadLatest = latestText(lead);
  return (
    <View className="pt-6">
      <Serif
        accessibilityRole="header"
        className="text-[26px] leading-8 font-semibold"
      >
        Top stories
      </Serif>
      <Body className="text-muted mt-1 text-[13px] leading-5">
        The last day’s most significant events, by impact and how widely they
        are reported.
      </Body>
      <View className="pt-6 pb-4">
        <EventCard
          event={lead.event}
          size="lead"
          time={updated(lead)}
          showSummary={!leadLatest}
        >
          {leadLatest ? (
            <View className="border-foreground mt-1 border-l-2 pl-3">
              <Kicker className="text-foreground">Latest</Kicker>
              <Body className="text-base leading-6">{leadLatest}</Body>
            </View>
          ) : null}
        </EventCard>
      </View>
      {rest.map((item) => {
        const latest = latestText(item);
        return (
          <View key={item.event.id} className="py-4">
            <EventCard event={item.event} time={updated(item)}>
              {latest ? <Development text={latest} lines={2} /> : null}
            </EventCard>
          </View>
        );
      })}
      <View className="bg-foreground mt-4 h-px" />
    </View>
  );
};

/** What is due: happenings reported as planned or expected and not yet under way, soonest first. */
const ComingUp = ({ events }: { events: EventCardData[] }) => {
  const [all, setAll] = useState(false);
  if (events.length === 0) {
    return null;
  }
  const shown = all ? events : events.slice(0, COMING_UP_SHOWN);
  return (
    <View className="pt-6">
      <Kicker accessibilityRole="header" className="text-foreground pb-1">
        Coming up
      </Kicker>
      <Rule />
      {shown.map((event) => {
        const time = eventTime(event.timeStart, event.timePrecision);
        return (
          <LinkRow
            key={event.id}
            href={`/event/${event.id}`}
            label={`${time}: ${event.title}`}
          >
            <View className="gap-0.5 py-2.5">
              <Mono className="text-[11px]">{time}</Mono>
              <Serif className="text-[17px] leading-6">{event.title}</Serif>
            </View>
          </LinkRow>
        );
      })}
      {events.length > shown.length ? (
        <TextButton
          label={`Show ${events.length - shown.length} more`}
          onPress={() => setAll(true)}
        />
      ) : null}
    </View>
  );
};

const DayHeading = ({ section }: { section: StreamDay }) => (
  <View className="bg-background pt-8 pb-1">
    <Serif
      accessibilityRole="header"
      className="text-[22px] leading-7 font-semibold"
    >
      {dayHeading(section.date)}
    </Serif>
  </View>
);

const renderItem = ({ item }: { item: StreamEntry }) => (
  <StreamRow entry={item} />
);
const renderSectionHeader = ({ section }: { section: StreamDay }) => (
  <DayHeading section={section} />
);
const keyOf = (entry: StreamEntry) => entry.key;
const Separator = () => <Rule />;

interface StreamScope {
  // expo-router types search params as an indexable record.
  [key: string]: string | undefined;
  scope?: string;
  entityId?: string;
  topicId?: string;
}

const ScopeBar = ({ scope }: { scope: string }) => (
  <View
    className="flex-row items-center justify-between gap-3 pt-3"
    style={{ paddingHorizontal: GUTTER }}
  >
    <Serif className="flex-1 text-lg" numberOfLines={1}>
      {scope}
    </Serif>
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`Clear ${scope}`}
      hitSlop={8}
      onPress={() =>
        router.setParams({
          scope: undefined,
          entityId: undefined,
          topicId: undefined,
        })
      }
      className="py-2 active:opacity-60"
    >
      <Kicker className="text-foreground">Clear</Kicker>
    </Pressable>
  </View>
);

const StreamList = ({
  filter,
  scope,
}: {
  filter: StreamFilter;
  scope: StreamScope;
}) => {
  const filters = {
    ...filter,
    entityId: scope.entityId ?? null,
    topicId: scope.topicId ?? null,
  };
  const query = useInfiniteQuery(
    orpc.ledger.stream.infiniteOptions({
      input: (cursor: string | null) => ({ cursor, ...filters }),
      initialPageParam: null,
      getNextPageParam: (page) => page.nextCursor,
    })
  );
  const filtered = isFiltered(filter) || scope.scope !== undefined;
  const briefing = useQuery(
    orpc.ledger.briefing.queryOptions({ enabled: !filtered })
  );
  // What is due follows the same filters, so it shows whether or not the briefing does.
  const comingUp = useQuery(
    orpc.ledger.comingUp.queryOptions({ input: filters })
  );
  const { refreshing, onRefresh } = usePullToRefresh(() =>
    Promise.all([
      query.refetch(),
      comingUp.refetch(),
      filtered ? null : briefing.refetch(),
    ])
  );

  if (query.isPending) {
    return <Loading />;
  }
  if (query.isError) {
    return <Failed error={query.error} retry={query.refetch} />;
  }

  return (
    <SectionList
      className="flex-1"
      contentContainerStyle={{ paddingHorizontal: GUTTER }}
      sections={groupStream(query.data.pages.flatMap((page) => page.items))}
      renderItem={renderItem}
      renderSectionHeader={renderSectionHeader}
      keyExtractor={keyOf}
      ItemSeparatorComponent={Separator}
      stickySectionHeadersEnabled
      onEndReachedThreshold={END_THRESHOLD}
      onEndReached={() => {
        if (query.hasNextPage && !query.isFetchingNextPage) {
          query.fetchNextPage();
        }
      }}
      refreshControl={
        <RefreshControl refreshing={refreshing} onRefresh={onRefresh} />
      }
      ListHeaderComponent={
        <>
          {filtered ? null : <Briefing items={briefing.data ?? []} />}
          <ComingUp events={comingUp.data ?? []} />
        </>
      }
      ListEmptyComponent={
        <Empty>
          {filtered ? "No matching updates" : "No material updates yet"}
        </Empty>
      }
      ListFooterComponent={<PageFooter loading={query.isFetchingNextPage} />}
    />
  );
};

const Stream = () => {
  const scope = useLocalSearchParams<StreamScope>();
  const [filter, setFilter] = useState<StreamFilter>({
    family: null,
    label: null,
  });
  return (
    <View className="bg-background flex-1">
      {scope.scope ? <ScopeBar scope={scope.scope} /> : null}
      <StreamFilters value={filter} onChange={setFilter} />
      <StreamList filter={filter} scope={scope} />
    </View>
  );
};

export default Stream;
