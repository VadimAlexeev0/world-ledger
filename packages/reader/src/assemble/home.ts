import { formatQuantity } from "../format";
import type { UpdateRecord } from "../records";
import { combineStandings, standingOf } from "../standing";
import type {
  FeedGroup,
  FeedItem,
  HomeView,
  StoryCard,
  UpcomingItem,
} from "../views/story";
import { chipOf, claimStanding } from "./claims";
import { unique } from "./ledger-index";
import type { LedgerIndex } from "./ledger-index";
import { FEED_WINDOW_MS, storyCard } from "./stories";

const DAY_MS = 86_400_000;
const TOP_STORIES = 5;
export const FEED_ITEMS = 60;
// Updates to one story within this span read as one moment in the feed.
const FEED_MOMENT_MS = 6 * 3_600_000;

export const feedItem = (ix: LedgerIndex, u: UpdateRecord): FeedItem | null => {
  const story = ix.stories.get(u.storyId);
  const event = u.eventId ? ix.events.get(u.eventId) : undefined;
  if (!story || event?.background || (u.eventId && !event)) {
    return null;
  }
  const updateClaims = u.claimIds.flatMap((id) => {
    const claim = ix.claims.get(id);
    return claim ? [claim] : [];
  });
  const figure =
    updateClaims.find((c) => c.quantity && c.central) ??
    updateClaims.find((c) => c.quantity);
  const chips = updateClaims.flatMap((c) =>
    (ix.assertionsByClaim.get(c.id) ?? []).flatMap((a) => {
      const source = ix.sources.get(a.sourceId);
      return source ? [chipOf(source)] : [];
    })
  );
  return {
    id: u.id,
    at: u.at,
    storyId: story.id,
    storyTitle: story.title,
    eventId: event?.id ?? null,
    headline: u.headline,
    change: u.kind,
    figure: figure?.quantity
      ? {
          value: formatQuantity(figure.quantity),
          measure: figure.quantity.measure,
        }
      : null,
    standing: combineStandings(
      updateClaims.filter((c) => c.central).map((c) => standingOf(c.label))
    ),
    sources: unique(chips, (s) => s.id),
  };
};

/** Newest first; a story's updates within a few hours of each other form one moment. */
export const feedGroups = (items: readonly FeedItem[]): FeedGroup[] => {
  const groups: FeedGroup[] = [];
  const open = new Map<string, FeedGroup>();
  for (const item of items) {
    const group = open.get(item.storyId);
    const last = group?.items.at(-1)?.at ?? group?.at ?? 0;
    if (group && last - item.at < FEED_MOMENT_MS) {
      if (item.change === "corroborated") {
        group.corroborated += 1;
      } else {
        group.items.push(item);
      }
      continue;
    }
    const fresh: FeedGroup = {
      id: item.id,
      storyId: item.storyId,
      storyTitle: item.storyTitle,
      at: item.at,
      items: item.change === "corroborated" ? [] : [item],
      corroborated: item.change === "corroborated" ? 1 : 0,
    };
    open.set(item.storyId, fresh);
    groups.push(fresh);
  }
  // A moment of corroborations alone still says something happened; lead with one of them.
  return groups.map((g) => {
    if (g.items.length > 0) {
      return g;
    }
    const lead = items.find((i) => i.id === g.id);
    return lead ? { ...g, items: [lead], corroborated: g.corroborated - 1 } : g;
  });
};

/** The feed over the updates the view holds: the last three days, newest first. */
export const feedOf = (
  ix: LedgerIndex,
  keep: (u: UpdateRecord) => boolean = () => true
): FeedGroup[] =>
  feedGroups(
    ix.records.updates
      .filter((u) => ix.now - u.at < FEED_WINDOW_MS && keep(u))
      .flatMap((u) => {
        const item = feedItem(ix, u);
        return item ? [item] : [];
      })
      .toSorted((a, b) => b.at - a.at)
      .slice(0, FEED_ITEMS)
  );

/** Scheduled happenings from every story's "what's next", from yesterday on. */
export const upcomingOf = (ix: LedgerIndex): UpcomingItem[] =>
  [...ix.stories.values()]
    .flatMap((story) =>
      story.blocks.flatMap((b) =>
        b.kind === "whats_next"
          ? b.items.map((item) => ({
              at: item.at,
              precision: item.precision,
              label: item.label,
              standing: combineStandings(
                item.cites.map((id) => claimStanding(ix, id))
              ),
              claimIds: item.cites,
              storyId: story.id,
              storyTitle: story.title,
            }))
          : []
      )
    )
    .filter((item) => Date.parse(item.at) >= ix.now - DAY_MS)
    .toSorted((a, b) => a.at.localeCompare(b.at));

/** Every story the view holds, as cards, heaviest first. */
export const rankedCards = (ix: LedgerIndex): StoryCard[] =>
  [...ix.stories.values()]
    .map((s) => storyCard(ix, s))
    .toSorted((a, b) => b.weight - a.weight);

export const homeView = (ix: LedgerIndex): HomeView => {
  const cards = rankedCards(ix);
  return {
    now: ix.now,
    top: cards.slice(0, TOP_STORIES),
    more: cards.slice(TOP_STORIES),
    feed: feedOf(ix),
    upcoming: upcomingOf(ix),
  };
};
