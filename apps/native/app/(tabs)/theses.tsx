import { useInfiniteQuery } from "@tanstack/react-query";
import { FlatList, RefreshControl, View } from "react-native";

import { LinkRow } from "@/components/link-row";
import {
  Empty,
  Failed,
  GUTTER,
  Loading,
  PageFooter,
  usePullToRefresh,
} from "@/components/screen";
import { TrustBadge } from "@/components/trust";
import { Mono, Rule, Serif } from "@/components/type";
import { joinMeta, plural, timeAgo } from "@/lib/format";
import type { Thesis } from "@/lib/types";
import { orpc } from "@/utils/orpc";

const END_THRESHOLD = 0.5;

const ThesisRow = ({ item }: { item: Thesis }) => (
  <LinkRow href={`/thesis/${item.id}`} label={`Thesis: ${item.proposition}`}>
    <View className="gap-2 py-5">
      <Serif className="text-lg leading-6">{item.proposition}</Serif>
      <View className="flex-row items-center gap-3">
        <TrustBadge label={item.trustLabel} />
        <Mono>
          {joinMeta([
            plural(item.claimCount, "claim"),
            item.lastEvidenceAt ? timeAgo(item.lastEvidenceAt) : null,
          ])}
        </Mono>
      </View>
    </View>
  </LinkRow>
);

const renderItem = ({ item }: { item: Thesis }) => <ThesisRow item={item} />;
const keyOf = (item: Thesis) => item.id;
const Separator = () => <Rule />;

const Theses = () => {
  const query = useInfiniteQuery(
    orpc.ledger.theses.infiniteOptions({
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

  return (
    <FlatList
      className="bg-background flex-1"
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
      ListEmptyComponent={<Empty>No theses yet</Empty>}
      ListFooterComponent={<PageFooter loading={query.isFetchingNextPage} />}
    />
  );
};

export default Theses;
