import { useInfiniteQuery } from "@tanstack/react-query";
import { router, useLocalSearchParams } from "expo-router";
import { useState } from "react";
import { FlatList, Pressable, RefreshControl, View } from "react-native";

import { EventCard } from "@/components/event-card";
import {
  Empty,
  Failed,
  GUTTER,
  Loading,
  PageFooter,
  usePullToRefresh,
} from "@/components/screen";
import { StreamFilters } from "@/components/stream-filters";
import type { StreamFilter } from "@/components/stream-filters";
import { Mono, Rule, Serif } from "@/components/type";
import { humanize, joinMeta, timeAgo } from "@/lib/format";
import type { StreamItem } from "@/lib/types";
import { orpc } from "@/utils/orpc";

const END_THRESHOLD = 0.5;

const StreamRow = ({ item }: { item: StreamItem }) => (
  <View className="gap-3 py-5">
    <View className="gap-1">
      <Mono className="tracking-wider uppercase">
        {joinMeta([timeAgo(item.update.createdAt), humanize(item.update.kind)])}
      </Mono>
      <Serif className="text-xl leading-7 font-semibold">
        {item.update.headline}
      </Serif>
    </View>
    <View className="border-separator border-l pl-3">
      <EventCard event={item.event} />
    </View>
  </View>
);

const renderItem = ({ item }: { item: StreamItem }) => (
  <StreamRow item={item} />
);
const keyOf = (item: StreamItem) => item.update.id;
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
      className="active:opacity-60"
    >
      <Mono className="text-foreground tracking-wider uppercase">Clear</Mono>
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
  const query = useInfiniteQuery(
    orpc.ledger.stream.infiniteOptions({
      input: (cursor: string | null) => ({
        cursor,
        ...filter,
        entityId: scope.entityId ?? null,
        topicId: scope.topicId ?? null,
      }),
      initialPageParam: null,
      getNextPageParam: (page) => page.nextCursor,
    })
  );
  const { refreshing, onRefresh } = usePullToRefresh(query.refetch);

  if (query.isPending) {
    return <Loading />;
  }
  if (query.isError) {
    return <Failed error={query.error} retry={query.refetch} />;
  }

  const filtered =
    filter.family !== null ||
    filter.label !== null ||
    scope.scope !== undefined;

  return (
    <FlatList
      className="flex-1"
      contentContainerStyle={{ paddingHorizontal: GUTTER }}
      data={query.data.pages.flatMap((page) => page.items)}
      renderItem={renderItem}
      keyExtractor={keyOf}
      ItemSeparatorComponent={Separator}
      onEndReachedThreshold={END_THRESHOLD}
      onEndReached={() => {
        if (query.hasNextPage && !query.isFetchingNextPage) {
          query.fetchNextPage();
        }
      }}
      refreshControl={
        <RefreshControl refreshing={refreshing} onRefresh={onRefresh} />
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
