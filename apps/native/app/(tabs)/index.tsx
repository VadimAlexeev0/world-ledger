import { useInfiniteQuery } from "@tanstack/react-query";
import { useState } from "react";
import { FlatList, RefreshControl, View } from "react-native";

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

const StreamList = ({ filter }: { filter: StreamFilter }) => {
  const query = useInfiniteQuery(
    orpc.ledger.stream.infiniteOptions({
      input: (cursor: string | null) => ({ cursor, ...filter }),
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

  const filtered = filter.family !== null || filter.label !== null;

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
  const [filter, setFilter] = useState<StreamFilter>({
    family: null,
    label: null,
  });
  return (
    <View className="bg-background flex-1">
      <StreamFilters value={filter} onChange={setFilter} />
      <StreamList filter={filter} />
    </View>
  );
};

export default Stream;
