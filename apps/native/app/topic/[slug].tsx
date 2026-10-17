import { useQuery } from "@tanstack/react-query";
import { useLocalSearchParams } from "expo-router";
import { View } from "react-native";

import { EventCard } from "@/components/event-card";
import { InStream } from "@/components/in-stream";
import { Empty, Failed, Loading, Screen } from "@/components/screen";
import { Mono, Rule, Serif } from "@/components/type";
import { plural } from "@/lib/format";
import { orpc } from "@/utils/orpc";

const TopicScreen = () => {
  const { slug } = useLocalSearchParams<{ slug: string }>();
  const query = useQuery(orpc.ledger.topic.queryOptions({ input: { slug } }));

  if (query.isPending) {
    return <Loading />;
  }
  if (query.isError) {
    return <Failed error={query.error} retry={query.refetch} />;
  }

  const { topic, events } = query.data;

  return (
    <Screen refetch={query.refetch}>
      <Serif accessibilityRole="header" className="text-3xl">
        {topic.name}
      </Serif>
      <View className="mt-2 mb-4 flex-row items-center gap-4">
        <Mono>{plural(events.length, "event")}</Mono>
        <InStream scope={topic.name} topicId={topic.id} />
      </View>
      <Rule />
      {events.map((event) => (
        <View key={event.id}>
          <View className="py-4">
            <EventCard event={event} />
          </View>
          <Rule />
        </View>
      ))}
      {events.length === 0 ? <Empty>No events yet</Empty> : null}
    </Screen>
  );
};

export default TopicScreen;
