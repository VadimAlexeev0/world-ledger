import { formatQuantity } from "../format";
import type { UpdateRecord } from "../records";
import { combineStandings, standingOf } from "../standing";
import type {
  FeedCursor,
  FeedGroup,
  FeedItem,
  HomeView,
  StoryCard,
  UpcomingItem,
} from "../views/story";
import { chipOf, claimStanding } from "./claims";
import { hasPage, storyIdsOf, storyTitle, unique } from "./ledger-index";
import type { LedgerIndex } from "./ledger-index";
import { FEED_WINDOW_MS, firstDispute, storyCard } from "./stories";

const DAY_MS = 86_400_000;
const TOP_STORIES = 5;
export const FEED_ITEMS = 60;
// Updates to one story within this span read as one moment in the feed.
const FEED_MOMENT_MS = 6 * 3_600_000;

export const feedItem = (ix: LedgerIndex, u: UpdateRecord): FeedItem | null => {
  const title = hasPage(ix, u.storyId) ? storyTitle(ix, u.storyId) : null;
  const event = u.eventId ? ix.events.get(u.eventId) : undefined;
  if (!title || event?.background || (u.eventId && !event)) {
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
    storyId: u.storyId,
    storyTitle: title,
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

// Newest first, and among updates one write filed together, the order the server pages them in.
const newestFirst = (a: FeedItem, b: FeedItem): number =>
  b.at - a.at || (a.id < b.id ? 1 : -1);

const itemsOf = (ix: LedgerIndex, updates: readonly UpdateRecord[]) =>
  updates
    .flatMap((u) => {
      const item = feedItem(ix, u);
      return item ? [item] : [];
    })
    .toSorted(newestFirst);

/**
 * The feed over the updates the view holds: the last three days, newest first, and where an older
 * page starts (the oldest update drawn, or the window's start when none was).
 */
export const feedOf = (
  ix: LedgerIndex,
  keep: (u: UpdateRecord) => boolean = () => true
): { feed: FeedGroup[]; feedNext: FeedCursor } => {
  const items = itemsOf(
    ix,
    ix.records.updates.filter((u) => ix.now - u.at < FEED_WINDOW_MS && keep(u))
  ).slice(0, FEED_ITEMS);
  const oldest = items.at(-1);
  return {
    feed: feedGroups(items),
    feedNext: oldest
      ? { at: oldest.at, id: oldest.id }
      : { at: ix.now - FEED_WINDOW_MS, id: "" },
  };
};

// Home shows only stories an editor has written up (owner, 21 Oct; design.md §5.2): one without an
// edition has only its filed title and unjudged claims, and it is reachable by link and search.
// A feed page loads story records without their editions, so the record's own flag decides.
const writtenUp = (ix: LedgerIndex) => (u: UpdateRecord) =>
  ix.stories.has(u.storyId) || ix.storyRecords.get(u.storyId)?.edited === true;

/** Every update the view holds, newest first, as moments: a page of the feed from the server. */
export const feedPageOf = (ix: LedgerIndex): FeedGroup[] =>
  feedGroups(itemsOf(ix, ix.records.updates.filter(writtenUp(ix))));

/**
 * One moment from two halves. A half of corroborations alone stood one up as its headline; joined,
 * corroborations are counted again, and one leads only if nothing else happened.
 */
const joinMoments = (newer: FeedGroup, older: FeedGroup): FeedGroup => {
  const items = [...newer.items, ...older.items];
  const listed = items.filter((i) => i.change !== "corroborated");
  const counted = items.length - listed.length;
  const corroborated = newer.corroborated + older.corroborated + counted;
  const [lead] = items;
  if (listed.length > 0 || !lead) {
    return { ...newer, items: listed, corroborated };
  }
  return { ...newer, items: [lead], corroborated: corroborated - 1 };
};

/**
 * The feed so far with an older page after it. A story's moment the page boundary cut is joined
 * again, as one page would have grouped it: the first moment of each story in the older page joins
 * that story's last moment so far when it falls within a moment's span of it.
 */
export const joinFeedPages = (
  shown: readonly FeedGroup[],
  older: readonly FeedGroup[]
): FeedGroup[] => {
  const joined = [...shown];
  // Each story's last moment so far, by its place in the joined list.
  const open = new Map(joined.map((g, i) => [g.storyId, i]));
  const seen = new Set<string>();
  for (const group of older) {
    const at = open.get(group.storyId);
    const last = at === undefined ? undefined : joined[at];
    const first = !seen.has(group.storyId);
    seen.add(group.storyId);
    const lastAt = last?.items.at(-1)?.at ?? last?.at;
    if (
      first &&
      at !== undefined &&
      last &&
      lastAt !== undefined &&
      lastAt - group.at < FEED_MOMENT_MS
    ) {
      joined[at] = joinMoments(last, group);
    } else {
      joined.push(group);
    }
  }
  return joined;
};

/** The feed a page came with, followed by the older pages fetched after it, in order. */
export const withOlderPages = (
  shown: readonly FeedGroup[],
  pages: readonly (readonly FeedGroup[])[]
): FeedGroup[] => {
  let feed = [...shown];
  for (const page of pages) {
    feed = joinFeedPages(feed, page);
  }
  return feed;
};

/** What the editors put in each story's "what's next". */
const whatsNextOf = (ix: LedgerIndex): UpcomingItem[] =>
  [...ix.stories.values()].flatMap((story) =>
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
  );

// Home's "Coming up" takes each story's soonest few, so one story's schedule never fills it
// (design.md §5.2).
const UPCOMING_PER_STORY = 2;
// Home's "Coming up" is the next four weeks, eight items at most (design.md §5.2): a front page's
// calendar, not every date the record holds.
const UPCOMING_WINDOW_MS = 28 * DAY_MS;
const UPCOMING_SHOWN = 8;

/** Scheduled happenings from yesterday on, as the editors put them in each story's "what's next". */
export const upcomingOf = (ix: LedgerIndex): UpcomingItem[] => {
  const perStory = new Map<string, number>();
  return whatsNextOf(ix)
    .filter((item) => {
      const at = Date.parse(item.at);
      return at >= ix.now - DAY_MS && at <= ix.now + UPCOMING_WINDOW_MS;
    })
    .toSorted((a, b) => a.at.localeCompare(b.at))
    .filter((item) => {
      const n = perStory.get(item.storyId) ?? 0;
      perStory.set(item.storyId, n + 1);
      return n < UPCOMING_PER_STORY;
    })
    .slice(0, UPCOMING_SHOWN);
};

/** The stories an editor has written up, as cards, heaviest first. */
export const rankedCards = (ix: LedgerIndex): StoryCard[] =>
  storyIdsOf(ix)
    .flatMap((id) => {
      const card = storyCard(ix, id);
      return card?.edited ? [card] : [];
    })
    .toSorted((a, b) => b.weight - a.weight);

// Disputes home shows: enough to show the ledger's work, few enough to stay a front page.
const HOME_DISPUTES = 4;

/** One dispute from each of the heaviest stories that has one. */
const disputesOf = (
  ix: LedgerIndex,
  cards: readonly StoryCard[]
): HomeView["disputes"] =>
  cards
    .flatMap((card) => {
      const tile = firstDispute(ix, card.id);
      return tile ? [{ storyId: card.id, storyTitle: card.title, tile }] : [];
    })
    .slice(0, HOME_DISPUTES);

export const homeView = (ix: LedgerIndex): HomeView => {
  const cards = rankedCards(ix);
  return {
    now: ix.now,
    top: cards.slice(0, TOP_STORIES),
    more: cards.slice(TOP_STORIES),
    ...feedOf(ix, writtenUp(ix)),
    upcoming: upcomingOf(ix),
    disputes: disputesOf(ix, cards),
    day: null,
  };
};
