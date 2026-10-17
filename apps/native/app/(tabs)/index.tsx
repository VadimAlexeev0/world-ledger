import { useInfiniteQuery } from "@tanstack/react-query";
import { Spinner } from "heroui-native";
import { FlatList, RefreshControl, View } from "react-native";

import { EventCard } from "@/components/event-card";
import {
  Empty,
  Failed,
  GUTTER,
  Loading,
  usePullToRefresh,
} from "@/components/screen";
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

const Stream = () => {
  const query = useInfiniteQuery(
    orpc.ledger.stream.infiniteOptions({
      input: (cursor: string | null) => ({ cursor }),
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

  const items = query.data.pages.flatMap((page) => page.items);

  return (
    <FlatList
      className="bg-background flex-1"
      contentContainerStyle={{ paddingHorizontal: GUTTER }}
      data={items}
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
      ListEmptyComponent={<Empty>No material updates yet</Empty>}
      ListFooterComponent={
        query.isFetchingNextPage ? (
          <View className="py-6">
            <Spinner color="default" />
          </View>
        ) : null
      }
    />
  );
};

export default Stream;
