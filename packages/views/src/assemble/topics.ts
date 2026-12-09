import { tilesOf } from "../tiles";
import type { BlockOf, BlockView } from "../views/blocks";
import type { StoryCard } from "../views/story";
import type { TopicView } from "../views/topic";
import { keyActorsOf } from "./actors";
import { storyClaims } from "./blocks";
import { sentenceView } from "./claims";
import { feedOf } from "./home";
import { storyTitle } from "./ledger-index";
import type { LedgerIndex } from "./ledger-index";
import { mergeSeries } from "./series";
import { storyCard } from "./stories";
import { sourcesBlock } from "./visuals";

// A topic is assembled by code from its stories (product.md §3.5): their spans on one
// arc, their figures merged by measure and party, the parties that recur across them, and who
// reports them all.

const SERIES_TILES = 2;

/** Each story's span: from its first reported happening to its latest. */
export const arcOf = (
  ix: LedgerIndex,
  storyIds: readonly string[]
): BlockOf<"arc">["stories"] =>
  storyIds
    .flatMap((id) => {
      const title = storyTitle(ix, id);
      const status =
        ix.stories.get(id)?.status ?? ix.storyRecords.get(id)?.status;
      const times = (ix.eventsByStory.get(id) ?? [])
        .filter((e) => !(e.background || e.scheduled))
        .map((e) => e.timeStart);
      if (!(title && status) || times.length === 0) {
        return [];
      }
      return [
        {
          id,
          title,
          start: Math.min(...times),
          end: Math.max(...times),
          status,
          events: times.length,
        },
      ];
    })
    .toSorted((a, b) => a.start - b.start || a.end - b.end);

const MIN_ARC_STORIES = 2;

const latestFirst = (cards: readonly StoryCard[]) =>
  cards.toSorted((a, b) => b.updatedAt - a.updatedAt);

export const topicView = (ix: LedgerIndex, id: string): TopicView | null => {
  const topic = ix.topics.get(id);
  if (!topic) {
    return null;
  }
  const storyIds = [...ix.storyRecords.values()]
    .filter((s) => s.topicIds.includes(id))
    .map((s) => s.id);
  const cards = storyIds
    .flatMap((sid) => {
      const card = storyCard(ix, sid);
      return card ? [card] : [];
    })
    .toSorted((a, b) => b.weight - a.weight);
  const [newest] = latestFirst(cards);
  const newestLead = latestFirst(cards).find((c) => c.lead)?.lead;
  const edition = ix.topicEditions.get(id);
  const series = mergeSeries(
    cards.flatMap((card) => ix.stories.get(card.id)?.blocks ?? []),
    ix
  );
  const actors = keyActorsOf(ix, storyIds);
  const arc = arcOf(ix, storyIds);
  const blocks: BlockView[] = [
    // One story is not an arc: its own page tells it.
    ...(arc.length >= MIN_ARC_STORIES
      ? [{ kind: "arc" as const, caption: "The arc", size: null, stories: arc }]
      : []),
    ...series.slice(0, SERIES_TILES),
  ];
  if (actors) {
    blocks.push(actors);
  }
  blocks.push(
    sourcesBlock(
      ix,
      storyIds.flatMap((sid) => storyClaims(ix, sid))
    )
  );
  const inTopic = new Set(storyIds);
  // The arc summary is its editor's; until there is one, the first line of the latest story with
  // one stands in.
  let summary = newestLead ? [newestLead] : [];
  if (edition) {
    summary = edition.summary.map((s) => sentenceView(ix, s));
  }
  return {
    id: topic.id,
    slug: topic.slug,
    name: topic.name,
    summary,
    status: cards.some((c) => c.status === "developing")
      ? "developing"
      : "settled",
    updatedAt: newest?.updatedAt ?? ix.now,
    now: ix.now,
    blocks,
    glance: tilesOf(blocks),
    stories: cards.filter((c) => c.status === "developing"),
    ended: cards.filter((c) => c.status === "settled"),
    ...feedOf(ix, (u) => inTopic.has(u.storyId)),
  };
};
