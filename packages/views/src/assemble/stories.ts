import type { Sentence, StoryEditorial } from "../contract";
import type { EventRecord } from "../records";
import { plainText } from "../text";
import { coverOf, smallCoverOf, tilesOf } from "../tiles";
import type { BlockOf, BlockView, Tile } from "../views/blocks";
import type {
  EventSection,
  StoryCard,
  StoryGist,
  StoryView,
} from "../views/story";
import { blockViews, headlineOf, storyClaims } from "./blocks";
import { claimView, sentenceView, stripOf } from "./claims";
import { derivedBlocks } from "./derived";
import { storyTitle } from "./ledger-index";
import type { LedgerIndex } from "./ledger-index";
import { sourcesBlock } from "./visuals";

const HOUR_MS = 3_600_000;
export const FEED_WINDOW_MS = 72 * HOUR_MS;
const IMPACT_WEIGHT = { low: 0, medium: 1, high: 2, critical: 3 } as const;
// Freshness counts for at most this much of a story's weight, lost over two days.
const MAX_AGE_PENALTY = 4;
const AGE_PENALTY_HOURS = 12;

// Before its first edition a story stands on its working title and its records: it weighs as the
// writer filed it, and it has no prose, no template and no chosen blocks.
const proseOf = (story: StoryEditorial | undefined): Sentence[] =>
  story
    ? [
        ...story.standfirst,
        ...story.blocks.flatMap((b) =>
          b.kind === "facts" || b.kind === "analysis" ? b.sentences : []
        ),
      ]
    : [];

/** The story's newest reported development: not background, not yet to come. */
export const latestEvent = (
  ix: LedgerIndex,
  storyId: string
): EventRecord | null =>
  (ix.eventsByStory.get(storyId) ?? [])
    .filter((e) => !(e.background || e.scheduled))
    .toSorted((a, b) => b.createdAt - a.createdAt)[0] ?? null;

/**
 * When the ledger last moved a story: its last material change, else its newest development, else
 * when its newest record was filed (a story of background alone has no development).
 */
export const storyUpdatedAt = (ix: LedgerIndex, id: string): number => {
  const filed = (ix.eventsByStory.get(id) ?? []).map((e) => e.createdAt);
  return (
    ix.storyRecords.get(id)?.lastMaterialAt ??
    latestEvent(ix, id)?.createdAt ??
    (filed.length > 0 ? Math.max(...filed) : ix.now)
  );
};

/**
 * Weight among top stories: the editor's significance, the impact of what happened in the last
 * three days, how widely it is reported, and how fresh it is.
 */
export const storyWeight = (ix: LedgerIndex, id: string): number => {
  const significance =
    ix.stories.get(id)?.significance ??
    ix.storyRecords.get(id)?.significance ??
    1;
  const recent = (ix.eventsByStory.get(id) ?? []).filter(
    (e) => !e.background && ix.now - e.createdAt < FEED_WINDOW_MS
  );
  const impact = Math.max(0, ...recent.map((e) => IMPACT_WEIGHT[e.impact]));
  const strip = stripOf(
    ix,
    recent.flatMap((e) => ix.claimsByEvent.get(e.id) ?? [])
  );
  const freshest = Math.max(0, ...recent.map((e) => e.createdAt));
  const ageHours = (ix.now - freshest) / HOUR_MS;
  return (
    significance * 2 +
    impact * 1.5 +
    Math.log2(1 + strip.sources) -
    Math.min(MAX_AGE_PENALTY, ageHours / AGE_PENALTY_HOURS)
  );
};

/** A story the view holds, edited or still on its working title; null when it holds neither. */
export const storyGist = (ix: LedgerIndex, id: string): StoryGist | null => {
  const story = ix.stories.get(id);
  const record = ix.storyRecords.get(id);
  const title = story?.title ?? record?.title;
  const status = story?.status ?? record?.status;
  if (!(title && status)) {
    return null;
  }
  const latest = latestEvent(ix, id);
  const first = story?.standfirst[0];
  return {
    id,
    title,
    edited: story !== undefined,
    topics: (record?.topicIds ?? []).flatMap((topicId) => {
      const topic = ix.topics.get(topicId);
      return topic ? [{ id: topic.id, name: topic.name }] : [];
    }),
    status,
    updatedAt: storyUpdatedAt(ix, id),
    lead: first ? sentenceView(ix, first) : null,
    latest: latest
      ? {
          eventId: latest.id,
          headline: headlineOf(ix, latest),
          at: latest.createdAt,
        }
      : null,
    strip: stripOf(ix, storyClaims(ix, id)),
  };
};

/** The blocks the editor chose; a story without an edition has none yet. */
const chosenBlocks = (ix: LedgerIndex, id: string): BlockView[] => {
  const story = ix.stories.get(id);
  return story ? blockViews(ix, story) : [];
};

/**
 * What the story's page draws: the editor's blocks, then what the record supports that they lack
 * (design.md §6), ahead of who is reporting, which closes the grid.
 */
const drawnBlocks = (ix: LedgerIndex, id: string): BlockView[] => {
  const chosen = chosenBlocks(ix, id);
  const story = ix.stories.get(id);
  if (!story) {
    return chosen;
  }
  const extra = derivedBlocks(ix, id, story.template, chosen);
  const at = chosen.findIndex((b) => b.kind === "sources");
  return at === -1
    ? [...chosen, ...extra]
    : [...chosen.slice(0, at), ...extra, ...chosen.slice(at)];
};

/** The claims a story's standfirst cites: what its card may put up as the news. */
const leadClaims = (ix: LedgerIndex, id: string): ReadonlySet<string> =>
  new Set((ix.stories.get(id)?.standfirst ?? []).flatMap((s) => s.cites));

/**
 * A card's picture: the editor's own picture first, then one the record supports, and only then
 * the editor's text (design.md §5.1: pictures first, text last).
 */
const coverFrom = (
  ix: LedgerIndex,
  id: string,
  pick: (
    tiles: readonly Tile[],
    lead: ReadonlySet<string>,
    anyKind: boolean
  ) => Tile | null
): Tile | null => {
  const lead = leadClaims(ix, id);
  const chosen = tilesOf(chosenBlocks(ix, id));
  return (
    pick(chosen, lead, false) ??
    pick(tilesOf(drawnBlocks(ix, id)), lead, false) ??
    pick(chosen, lead, true)
  );
};

/**
 * A story on a card, its picture drawn from what the editor chose. A story without an edition has
 * no picture: its card is its working title, its latest development and its coverage line.
 */
/** A story's first dispute as its page draws it, for home's "Where accounts differ" (design.md §5.2). */
export const firstDispute = (ix: LedgerIndex, id: string): Tile | null =>
  tilesOf(chosenBlocks(ix, id)).find(
    (t) => t.content.kind === "dispute" && t.content.accounts.length > 1
  ) ?? null;

export const storyCard = (ix: LedgerIndex, id: string): StoryCard | null => {
  const gist = storyGist(ix, id);
  if (!gist) {
    return null;
  }
  return {
    ...gist,
    template: ix.stories.get(id)?.template ?? null,
    cover: coverFrom(ix, id, coverOf),
    smallCover: coverFrom(ix, id, smallCoverOf),
    weight: storyWeight(ix, id),
  };
};

/** Whether anything has happened in a story yet: background alone, or a date to come, is not news. */
export const hasNews = (ix: LedgerIndex, id: string): boolean =>
  (ix.storyRecords.get(id)?.lastMaterialAt ?? null) !== null ||
  latestEvent(ix, id) !== null;

export const eventSection = (
  ix: LedgerIndex,
  event: EventRecord
): EventSection => {
  const eventClaims = ix.claimsByEvent.get(event.id) ?? [];
  return {
    id: event.id,
    storyId: event.storyId,
    headline: headlineOf(ix, event),
    when: { at: event.timeStart, precision: event.timePrecision },
    place: event.place,
    country: event.country,
    background: event.background,
    scheduled: event.scheduled,
    claims: eventClaims
      .map((c) => claimView(ix, c))
      .toSorted(
        (a, b) =>
          Number(b.central) - Number(a.central) ||
          b.sources.length - a.sources.length
      ),
    strip: stripOf(ix, eventClaims),
  };
};

/**
 * The stories linked to this one, each once: two editors may each link the pair (dry-4 linked
 * Nigeria's two election stories both ways), and this story's own link is kept.
 */
const relatedOf = (ix: LedgerIndex, id: string): StoryView["related"] => {
  const related = new Map<string, StoryView["related"][number]>();
  for (const link of ix.records.storyLinks) {
    const outgoing = link.fromStoryId === id;
    if (!(outgoing || link.toStoryId === id)) {
      continue;
    }
    const otherId = outgoing ? link.toStoryId : link.fromStoryId;
    const title = storyTitle(ix, otherId);
    const key = `${otherId} ${link.type}`;
    if (title && (outgoing || !related.has(key))) {
      related.set(key, { id: otherId, title, via: link.type, outgoing });
    }
  }
  return [...related.values()];
};

// The roles that make an entity a party to what happened, not its place or a passing mention.
const PARTY_ROLES: ReadonlySet<string> = new Set(["actor", "target"]);

/** The party in most of a story's events, to centre the graph on when the editor drew no web. */
const mainParty = (ix: LedgerIndex, id: string): string | null => {
  const counts = new Map<string, number>();
  for (const event of ix.eventsByStory.get(id) ?? []) {
    const parties = (ix.rolesByEvent.get(event.id) ?? []).filter((r) =>
      PARTY_ROLES.has(r.role)
    );
    for (const entityId of new Set(parties.map((r) => r.entityId))) {
      if (ix.entities.has(entityId)) {
        counts.set(entityId, (counts.get(entityId) ?? 0) + 1);
      }
    }
  }
  let best: string | null = null;
  for (const [entityId, n] of counts) {
    if (best === null || n > (counts.get(best) ?? 0)) {
      best = entityId;
    }
  }
  return best;
};

export const storyView = (ix: LedgerIndex, id: string): StoryView | null => {
  const card = storyCard(ix, id);
  if (!card) {
    return null;
  }
  const story = ix.stories.get(id);
  const prose = proseOf(story);
  const blocks = drawnBlocks(ix, id);
  // Who is reporting is part of every story's glance; its tile also closes gaps in the packing.
  if (!blocks.some((b) => b.kind === "sources")) {
    blocks.push(sourcesBlock(ix, storyClaims(ix, id)));
  }
  const glance = tilesOf(blocks);
  const actors = blocks.find(
    (b): b is BlockOf<"actors"> => b.kind === "actors"
  );
  return {
    ...card,
    now: ix.now,
    cover: coverFrom(ix, id, coverOf),
    standfirst: (story?.standfirst ?? []).map((s) => sentenceView(ix, s)),
    blocks,
    glance,
    events: (ix.eventsByStory.get(id) ?? [])
      .toSorted((a, b) => a.timeStart - b.timeStart)
      .map((e) => eventSection(ix, e)),
    checks: {
      checked: prose.length,
      revised: prose.flatMap((s) =>
        s.check.status === "revised"
          ? [
              {
                text: plainText(s.text),
                before: plainText(s.check.before),
                reason: s.check.reason,
              },
            ]
          : []
      ),
      corrected: prose
        .flatMap((s) =>
          s.check.status === "corrected"
            ? [
                {
                  text: plainText(s.text),
                  before: plainText(s.check.before),
                  reason: s.check.reason,
                  at: s.check.at,
                },
              ]
            : []
        )
        .toSorted((a, b) => b.at - a.at),
    },
    related: relatedOf(ix, id),
    graphCenter: actors?.nodes[0]?.id ?? mainParty(ix, id),
  };
};
