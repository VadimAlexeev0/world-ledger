import { useQuery } from "@tanstack/react-query";
import { FlatList, RefreshControl, View } from "react-native";

import { LinkRow } from "@/components/link-row";
import {
  Empty,
  Failed,
  GUTTER,
  Loading,
  usePullToRefresh,
} from "@/components/screen";
import { Mono, Rule, Serif } from "@/components/type";
import { joinMeta, plural, timeAgo } from "@/lib/format";
import type { Topic } from "@/lib/types";
import { orpc } from "@/utils/orpc";

const TopicRow = ({ item }: { item: Topic }) => (
  <LinkRow href={`/topic/${item.slug}`} label={`Topic: ${item.name}`}>
    <View className="flex-row items-baseline justify-between gap-4 py-4">
      <Serif className="flex-1 text-lg">{item.name}</Serif>
      <Mono>
        {joinMeta([
          plural(item.events, "event"),
          item.lastMaterialAt ? timeAgo(item.lastMaterialAt) : null,
        ])}
      </Mono>
    </View>
  </LinkRow>
);

const renderItem = ({ item }: { item: Topic }) => <TopicRow item={item} />;
const keyOf = (item: Topic) => item.id;
const Separator = () => <Rule />;

const Topics = () => {
  const query = useQuery(orpc.ledger.topics.queryOptions());
  const { refreshing, onRefresh } = usePullToRefresh(query.refetch);

  if (query.isPending) {
    return <Loading />;
  }
  if (query.isError) {
    return <Failed error={query.error} retry={query.refetch} />;
  }

  return (
    <FlatList
      className="bg-background flex-1"
      contentContainerStyle={{ paddingHorizontal: GUTTER }}
      data={query.data}
      renderItem={renderItem}
      keyExtractor={keyOf}
      ItemSeparatorComponent={Separator}
      refreshControl={
        <RefreshControl refreshing={refreshing} onRefresh={onRefresh} />
      }
      ListEmptyComponent={<Empty>No topics yet</Empty>}
    />
  );
};

export default Topics;
