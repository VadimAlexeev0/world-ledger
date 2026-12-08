import { plural } from "@world-ledger/views/format";
import type { TopicView } from "@world-ledger/views/views/topic";

import { orpc } from "@/utils/orpc";

import { Ago } from "../ago";
import { useTopicView } from "../data/views";
import { Fold, Part } from "../fold";
import { StoryCardView } from "../home/cards";
import { Feed } from "../home/feed";
import { PageUpdates } from "../new-updates";
import { TopicMenu } from "../owner-menu";
import { Prose } from "../prose";
import { BlockSheet } from "../sheets/sheet";
import { BackLink } from "../shell/shell";
import { EmptyLine, SkeletonLines, ViewState } from "../states";
import { GlanceGrid, GlanceSkeleton } from "../tiles/tile";
import { useVisit } from "../trail";

const TopicHeader = ({ topic }: { topic: TopicView }) => {
  const count = topic.stories.length + topic.ended.length;
  return (
    <header className="tablet:pt-8 tablet:pb-14 max-w-[50rem] pt-6 pb-10">
      <BackLink className="tablet:mb-8 mb-6 -ml-1" />
      <div className="rd-label flex flex-wrap items-center gap-x-3">
        <span className="text-rd-accent">Topic</span>
        <span className="text-rd-ink-3">
          {topic.status === "developing" ? "Developing" : "Settled"}
        </span>
      </div>
      <div className="mt-3 flex items-start gap-3">
        <h1 className="rd-display min-w-0 flex-1 text-balance">{topic.name}</h1>
        <TopicMenu id={topic.id} name={topic.name} />
      </div>
      {topic.summary.length > 0 && (
        <Prose
          sentences={topic.summary}
          className="rd-lede text-rd-ink-2 mt-6 text-pretty"
        />
      )}
      <p className="rd-footnote text-rd-ink-3 mt-7">
        Updated <Ago at={topic.updatedAt} /> ·{" "}
        {plural(count, "story", "stories")}
      </p>
    </header>
  );
};

const StoryCards = ({
  cards,
  topicId,
}: {
  cards: TopicView["stories"];
  topicId: string;
}) => (
  <div className="tablet:grid-cols-2 grid gap-x-4 gap-y-12">
    {cards.map((card) => (
      <StoryCardView key={card.id} card={card} besidesTopic={topicId} />
    ))}
  </div>
);

const TopicBody = ({
  topic,
  open,
  onOpen,
}: {
  topic: TopicView;
  open: number | undefined;
  onOpen: (block?: number) => void;
}) => {
  useVisit(`/topics/${topic.id}`, topic.name);
  const openBlock = open === undefined ? undefined : topic.blocks[open];
  return (
    <article>
      <PageUpdates
        scope={{ topicId: topic.id }}
        since={topic.now}
        queryKey={orpc.reader.topic.key({ input: { id: topic.id } })}
      />
      <TopicHeader topic={topic} />
      {topic.glance.length > 0 && (
        <GlanceGrid
          tiles={topic.glance}
          onOpen={(tile) => onOpen(tile.block)}
        />
      )}
      <div className="tablet:mt-20 mt-14">
        <Part label="Stories" note="Most significant first">
          {topic.stories.length > 0 ? (
            <StoryCards cards={topic.stories} topicId={topic.id} />
          ) : (
            <EmptyLine>No story in this topic is developing now.</EmptyLine>
          )}
          {topic.ended.length > 0 && (
            <Fold
              large
              className="mt-12"
              label={plural(
                topic.ended.length,
                "settled story",
                "settled stories"
              )}
            >
              <div className="mt-8">
                <StoryCards cards={topic.ended} topicId={topic.id} />
              </div>
            </Fold>
          )}
        </Part>
        <Part label="Latest">
          <Feed
            key={`${topic.feedNext.at}${topic.feedNext.id}`}
            groups={topic.feed}
            next={topic.feedNext}
            scope={{ topicId: topic.id }}
          />
        </Part>
      </div>
      {openBlock && (
        <BlockSheet
          block={openBlock}
          context={topic.name}
          onClose={() => onOpen()}
        />
      )}
    </article>
  );
};

const TopicSkeleton = () => (
  <div className="tablet:pb-14 max-w-[50rem] pt-14 pb-10">
    <SkeletonLines lines={1} last="20%" className="rd-label" />
    <SkeletonLines lines={1} last="60%" className="rd-display mt-3" />
    <SkeletonLines lines={3} className="rd-lede mt-6" />
    <GlanceSkeleton className="mt-14" />
  </div>
);

/** A topic (product.md §3.5): a long arc assembled from its stories. */
export const TopicPage = ({
  id,
  open,
  onOpen,
}: {
  id: string;
  open: number | undefined;
  onOpen: (block?: number) => void;
}) => {
  const query = useTopicView(id);
  return (
    <div className="rd-page pb-24">
      <ViewState
        query={query}
        what="topic"
        skeleton={<TopicSkeleton />}
        notFound={{
          title: "No such topic",
          sentence: "The ledger follows no topic at this address.",
        }}
      >
        {(topic) => <TopicBody topic={topic} open={open} onOpen={onOpen} />}
      </ViewState>
    </div>
  );
};
