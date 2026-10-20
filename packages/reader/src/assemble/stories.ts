import type { Sentence, StoryEditorial } from "../contract";
import type { EventRecord } from "../records";
import { plainText } from "../text";
import { coverOf, tilesOf } from "../tiles";
import type { BlockOf } from "../views/blocks";
import type {
  EventSection,
  StoryCard,
  StoryGist,
  StoryView,
} from "../views/story";
import { blockViews, headlineOf, storyClaims } from "./blocks";
import { claimView, sentenceView, stripOf } from "./claims";
import { storyTitle } from "./ledger-index";
import type { LedgerIndex } from "./ledger-index";
import { sourcesBlock } from "./visuals";

const HOUR_MS = 3_600_000;
export const FEED_WINDOW_MS = 72 * HOUR_MS;
const IMPACT_WEIGHT = { low: 0, medium: 1, high: 2, critical: 3 } as const;
// Freshness counts for at most this much of a story's weight, lost over two days.
const MAX_AGE_PENALTY = 4;
const AGE_PENALTY_HOURS = 12;

const proseOf = (story: StoryEditorial): Sentence[] => [
  ...story.standfirst,
  ...story.blocks.flatMap((b) =>
    b.kind === "facts" || b.kind === "analysis" ? b.sentences : []
  ),
];

/** The story's newest reported development: not background, not yet to come. */
export const latestEvent = (
  ix: LedgerIndex,
  storyId: string
): EventRecord | null =>
  (ix.eventsByStory.get(storyId) ?? [])
    .filter((e) => !(e.background || e.scheduled))
    .toSorted((a, b) => b.createdAt - a.createdAt)[0] ?? null;

/**
 * Weight among top stories: the editor's significance, the impact of what happened in the last
 * three days, how widely it is reported, and how fresh it is.
 */
export const storyWeight = (ix: LedgerIndex, story: StoryEditorial): number => {
  const recent = (ix.eventsByStory.get(story.id) ?? []).filter(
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
    story.significance * 2 +
    impact * 1.5 +
    Math.log2(1 + strip.sources) -
    Math.min(MAX_AGE_PENALTY, ageHours / AGE_PENALTY_HOURS)
  );
};

export const storyGist = (
  ix: LedgerIndex,
  story: StoryEditorial
): StoryGist => {
  const latest = latestEvent(ix, story.id);
  const [first] = story.standfirst;
  const record = ix.storyRecords.get(story.id);
  return {
    id: story.id,
    title: story.title,
    topics: (record?.topicIds ?? []).flatMap((id) => {
      const topic = ix.topics.get(id);
      return topic ? [{ id: topic.id, name: topic.name }] : [];
    }),
    status: story.status,
    updatedAt: record?.lastMaterialAt ?? latest?.createdAt ?? ix.now,
    lead: first
      ? sentenceView(ix, first)
      : {
          segments: [],
          standing: "uncorroborated",
          claimIds: [],
          sources: [],
          check: { status: "confirmed" },
        },
    latest: latest
      ? {
          eventId: latest.id,
          headline: headlineOf(ix, latest),
          at: latest.createdAt,
        }
      : null,
    strip: stripOf(ix, storyClaims(ix, story.id)),
  };
};

export const storyCard = (
  ix: LedgerIndex,
  story: StoryEditorial
): StoryCard => ({
  ...storyGist(ix, story),
  template: story.template,
  cover: coverOf(tilesOf(blockViews(ix, story))),
  weight: storyWeight(ix, story),
});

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

const relatedOf = (ix: LedgerIndex, id: string): StoryView["related"] =>
  ix.records.storyLinks.flatMap((link) => {
    const outgoing = link.fromStoryId === id;
    if (!(outgoing || link.toStoryId === id)) {
      return [];
    }
    const otherId = outgoing ? link.toStoryId : link.fromStoryId;
    const title = storyTitle(ix, otherId);
    return title ? [{ id: otherId, title, via: link.type, outgoing }] : [];
  });

export const storyView = (ix: LedgerIndex, id: string): StoryView | null => {
  const story = ix.stories.get(id);
  if (!story) {
    return null;
  }
  const prose = proseOf(story);
  const blocks = blockViews(ix, story);
  // Who is reporting is part of every story's glance; its tile also closes gaps in the packing.
  if (!blocks.some((b) => b.kind === "sources")) {
    blocks.push(sourcesBlock(ix, storyClaims(ix, id)));
  }
  const glance = tilesOf(blocks);
  const actors = blocks.find(
    (b): b is BlockOf<"actors"> => b.kind === "actors"
  );
  return {
    ...storyGist(ix, story),
    template: story.template,
    cover: coverOf(glance),
    weight: storyWeight(ix, story),
    standfirst: story.standfirst.map((s) => sentenceView(ix, s)),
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
    },
    related: relatedOf(ix, id),
    graphCenter: actors?.nodes[0]?.id ?? null,
  };
};
