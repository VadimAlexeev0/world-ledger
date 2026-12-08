import { useQuery } from "@tanstack/react-query";
import { formatToday, pausedNote } from "@world-ledger/views/format";
import type { HomeView } from "@world-ledger/views/views/story";
import { router } from "expo-router";
import { View } from "react-native";

import { Txt } from "@/components/txt";
import { authClient } from "@/lib/auth-client";
import { useNow } from "@/lib/now";
import { LeadStory, MoreStories, StoryCardView } from "@/reading/cards";
import { QuietButton } from "@/reading/detail";
import { ComingUp, Feed } from "@/reading/feed";
import { EmptyLine, Part, Scroll, ViewState } from "@/reading/page";
import { orpc } from "@/utils/orpc";

// Today (product.md §3.2): the lead, the stories beside it, more stories, latest and coming up,
// in one column on a phone (design.md §9).

const Header = () => {
  const now = useNow();
  const status = useQuery(orpc.reader.status.queryOptions());
  const { data: session } = authClient.useSession();
  // A paused ledger says so under the date (design.md §8): its newest story is not today's news.
  const paused = status.data ? pausedNote(status.data, now) : null;
  return (
    <View className="gap-1 pb-6">
      <View className="flex-row items-baseline justify-between">
        <Txt t="title-1" accessibilityRole="header">
          Today
        </Txt>
        <QuietButton
          label={session?.user ? "Account" : "Sign in"}
          onPress={() => router.push(session?.user ? "/account" : "/login")}
        />
      </View>
      <Txt t="headline" color="rd-ink-3" weight={500}>
        {formatToday(now)}
      </Txt>
      {paused && (
        <Txt t="footnote" color="rd-ink-2" style={{ marginTop: 4 }}>
          {paused}
        </Txt>
      )}
    </View>
  );
};

const Body = ({ home }: { home: HomeView }) => {
  const [lead, ...beside] = home.top;
  if (!lead) {
    return (
      <EmptyLine>
        No stories yet. They appear here as the ledger records them.
      </EmptyLine>
    );
  }
  return (
    <>
      <LeadStory card={lead} now={home.now} />
      {beside.length > 0 && (
        <View style={{ marginTop: 40, gap: 32 }}>
          {beside.map((card) => (
            <StoryCardView key={card.id} card={card} now={home.now} />
          ))}
        </View>
      )}
      {home.more.length > 0 && (
        <Part title="More stories">
          <MoreStories cards={home.more} now={home.now} />
        </Part>
      )}
      <Part title="Latest">
        <Feed
          key={`${home.feedNext.at}${home.feedNext.id}`}
          groups={home.feed}
          next={home.feedNext}
          scope={{}}
          now={home.now}
        />
      </Part>
      <Part title="Coming up">
        <ComingUp items={home.upcoming} />
      </Part>
    </>
  );
};

const Today = () => {
  const query = useQuery(orpc.reader.home.queryOptions());
  return (
    <ViewState query={query} what="day’s stories">
      {(home) => (
        <Scroll refetch={query.refetch} bare>
          <Header />
          <Body home={home} />
        </Scroll>
      )}
    </ViewState>
  );
};

export default Today;
