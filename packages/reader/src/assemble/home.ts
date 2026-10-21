import { formatQuantity } from "../format";
import type { EventRecord, UpdateRecord } from "../records";
import { combineStandings, standingOf } from "../standing";
import type {
  FeedCursor,
  FeedGroup,
  FeedItem,
  HomeView,
  StoryCard,
  UpcomingItem,
} from "../views/story";
import { centralStanding, chipOf, claimStanding } from "./claims";
import { hasPage, storyIdsOf, storyTitle, unique } from "./ledger-index";
import type { LedgerIndex } from "./ledger-index";
import { FEED_WINDOW_MS, hasNews, storyCard } from "./stories";

const DAY_MS = 86_400_000;
// "2026-10-27": the length of a day in an ISO timestamp.
const ISO_DAY = 10;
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

/** Every update the view holds, newest first, as moments: a page of the feed from the server. */
export const feedPageOf = (ix: LedgerIndex): FeedGroup[] =>
  feedGroups(itemsOf(ix, ix.records.updates));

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

// The calendar is kept to the day, week or month; a date known only to its year is not listed.
const CALENDAR_PRECISION: Partial<
  Record<EventRecord["timePrecision"], UpcomingItem["precision"]>
> = { minute: "day", hour: "day", day: "day", week: "week", month: "month" };

/**
 * A story without an edition has no "what's next" yet; its scheduled events stand in, headlined as
 * filed and resting on their central claims.
 */
const scheduledOf = (ix: LedgerIndex, storyId: string): UpcomingItem[] =>
  (ix.eventsByStory.get(storyId) ?? []).flatMap((event) => {
    const precision = CALENDAR_PRECISION[event.timePrecision];
    const title = storyTitle(ix, storyId);
    if (!(event.scheduled && precision && title)) {
      return [];
    }
    const central = (ix.claimsByEvent.get(event.id) ?? []).filter(
      (c) => c.central
    );
    return [
      {
        at: new Date(event.timeStart).toISOString().slice(0, ISO_DAY),
        precision,
        label: event.headline,
        standing: centralStanding(central),
        claimIds: central.map((c) => c.id),
        storyId,
        storyTitle: title,
      },
    ];
  });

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

/**
 * Scheduled happenings from yesterday on: every story's "what's next", and the scheduled events of
 * stories not yet written up.
 */
export const upcomingOf = (ix: LedgerIndex): UpcomingItem[] =>
  [
    ...whatsNextOf(ix),
    ...storyIdsOf(ix)
      .filter((id) => !ix.stories.has(id))
      .flatMap((id) => scheduledOf(ix, id)),
  ]
    .filter((item) => Date.parse(item.at) >= ix.now - DAY_MS)
    .toSorted((a, b) => a.at.localeCompare(b.at));

/**
 * Every story the view holds, as cards: those written up first, heaviest first. A story still on
 * its working title follows them, so it never leads the day without a first line to lead with, and
 * only once something has happened in it.
 */
export const rankedCards = (ix: LedgerIndex): StoryCard[] =>
  storyIdsOf(ix)
    .flatMap((id) => {
      const card = storyCard(ix, id);
      return card && (card.edited || hasNews(ix, id)) ? [card] : [];
    })
    .toSorted(
      (a, b) => Number(b.edited) - Number(a.edited) || b.weight - a.weight
    );

export const homeView = (ix: LedgerIndex): HomeView => {
  const cards = rankedCards(ix);
  return {
    now: ix.now,
    top: cards.slice(0, TOP_STORIES),
    more: cards.slice(TOP_STORIES),
    ...feedOf(ix),
    upcoming: upcomingOf(ix),
  };
};
