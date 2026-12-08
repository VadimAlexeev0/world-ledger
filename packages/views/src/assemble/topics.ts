import { tilesOf } from "../tiles";
import type { BlockOf, BlockView } from "../views/blocks";
import type { StoryCard } from "../views/story";
import type { TopicView } from "../views/topic";
import { storyClaims } from "./blocks";
import { entityChip, sentenceView } from "./claims";
import { feedOf } from "./home";
import { storyTitle } from "./ledger-index";
import type { LedgerIndex } from "./ledger-index";
import { relationViews } from "./relations";
import { mergeSeries } from "./series";
import { storyCard } from "./stories";
import { joinedOnly, sourcesBlock } from "./visuals";

// A topic is assembled by code from its stories (product.md §3.5): their spans on one
// arc, their figures merged by measure and party, the parties that recur across them, and who
// reports them all.

const KEY_ACTORS = 8;
const MIN_ACTORS = 2;
// Fewer ties than this make a sentence, not a web.
const MIN_TIES = 2;
const SERIES_TILES = 2;
// Parties, not places or instruments, make up a topic's cast.
const PARTY_TYPES = new Set(["state", "organization", "armed_group", "person"]);
const ACTING_ROLES = new Set(["actor", "target"]);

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

/** The parties that recur across a topic's stories, and the relations among them. */
export const keyActorsOf = (
  ix: LedgerIndex,
  storyIds: readonly string[]
): BlockOf<"actors"> | null => {
  const inStories = new Set(storyIds);
  const reach = new Map<string, { stories: Set<string>; events: number }>();
  for (const role of ix.records.roles) {
    const storyId = ix.events.get(role.eventId)?.storyId;
    const entity = ix.entities.get(role.entityId);
    if (
      storyId &&
      inStories.has(storyId) &&
      entity &&
      PARTY_TYPES.has(entity.type) &&
      ACTING_ROLES.has(role.role)
    ) {
      const seen = reach.get(entity.id) ?? { stories: new Set(), events: 0 };
      seen.stories.add(storyId);
      seen.events += 1;
      reach.set(entity.id, seen);
    }
  }
  const ranked = [...reach]
    .toSorted(
      ([, a], [, b]) => b.stories.size - a.stories.size || b.events - a.events
    )
    .slice(0, KEY_ACTORS)
    .map(([id]) => id);
  const cast = new Set(ranked);
  // The topic's own ties, as its reporting states them: a tie from reference data ("the Israel
  // Defense Forces in Israel") tells a reader of the topic nothing (design.md §5.2).
  const edges = relationViews(
    ix,
    (r) => !r.reference && cast.has(r.subjectId) && cast.has(r.objectId)
  );
  // A web needs lines: parties no relation joins are left to the stories, and one line is a
  // sentence, not a web.
  const joined = joinedOnly(ranked, edges);
  if (joined.length < MIN_ACTORS || edges.length < MIN_TIES) {
    return null;
  }
  return {
    kind: "actors",
    caption: "Key actors",
    size: null,
    center: null,
    nodes: joined.flatMap((id) => {
      const entity = ix.entities.get(id);
      return entity ? [entityChip(entity)] : [];
    }),
    edges,
  };
};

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
