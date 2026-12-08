import { useQuery } from "@tanstack/react-query";
import { formatAgo, plural } from "@world-ledger/views/format";
import type { TopicView } from "@world-ledger/views/views/topic";
import { useLocalSearchParams } from "expo-router";
import { useState } from "react";
import { View } from "react-native";

import { Txt } from "@/components/txt";
import { Glance } from "@/reading/blocks";
import { StoryCardView } from "@/reading/cards";
import { QuietButton } from "@/reading/detail";
import { Feed } from "@/reading/feed";
import { EmptyLine, Part, Scroll, ViewState } from "@/reading/page";
import { Prose } from "@/reading/prose";
import { orpc } from "@/utils/orpc";

// A long arc (product.md §3.5), as on the web (apps/web/src/reading/pages/topic.tsx): summary,
// glance grid, its developing stories, the settled ones folded, and its latest updates.

const Cards = ({
  cards,
  now,
}: {
  cards: TopicView["stories"];
  now: number;
}) => (
  <View style={{ gap: 32 }}>
    {cards.map((card) => (
      <StoryCardView key={card.id} card={card} now={now} />
    ))}
  </View>
);

const Body = ({
  topic,
  refetch,
}: {
  topic: TopicView;
  refetch: () => Promise<unknown>;
}) => {
  const [settled, setSettled] = useState(false);
  const count = topic.stories.length + topic.ended.length;
  return (
    <Scroll refetch={refetch}>
      <View className="gap-3 pb-8">
        <View className="flex-row gap-3">
          <Txt t="label" color="rd-accent">
            Topic
          </Txt>
          <Txt t="label" color="rd-ink-3">
            {topic.status === "developing" ? "Developing" : "Settled"}
          </Txt>
        </View>
        <Txt t="display" accessibilityRole="header">
          {topic.name}
        </Txt>
        {topic.summary.length > 0 && (
          <Prose sentences={topic.summary} t="lede" color="rd-ink-2" />
        )}
        <Txt t="footnote" color="rd-ink-3">
          {`Updated ${formatAgo(topic.updatedAt, topic.now)} · ${plural(count, "story", "stories")}`}
        </Txt>
      </View>
      <Glance tiles={topic.glance} blocks={topic.blocks} />
      <Part title="Stories">
        <Txt t="footnote" color="rd-ink-3" style={{ marginTop: -6 }}>
          Most significant first
        </Txt>
        {topic.stories.length > 0 ? (
          <Cards cards={topic.stories} now={topic.now} />
        ) : (
          <EmptyLine>No story in this topic is developing now.</EmptyLine>
        )}
        {topic.ended.length > 0 &&
          (settled ? (
            <View style={{ marginTop: 24 }}>
              <Cards cards={topic.ended} now={topic.now} />
            </View>
          ) : (
            <QuietButton
              label={plural(
                topic.ended.length,
                "settled story",
                "settled stories"
              )}
              onPress={() => setSettled(true)}
            />
          ))}
      </Part>
      <Part title="Latest">
        <Feed
          key={`${topic.feedNext.at}${topic.feedNext.id}`}
          groups={topic.feed}
          next={topic.feedNext}
          scope={{ topicId: topic.id }}
          now={topic.now}
        />
      </Part>
    </Scroll>
  );
};

const TopicScreen = () => {
  const { id } = useLocalSearchParams<{ id: string }>();
  const query = useQuery(orpc.reader.topic.queryOptions({ input: { id } }));
  return (
    <ViewState query={query} what="topic">
      {(topic) => <Body topic={topic} refetch={query.refetch} />}
    </ViewState>
  );
};

export default TopicScreen;
