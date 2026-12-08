import {
  storyLinkTypes,
  storyStatuses,
  updateKinds,
} from "@world-ledger/domain/vocabulary";
import { z } from "zod";

import { templates } from "../contract";
import {
  claimViewSchema,
  sentenceViewSchema,
  sourceChipSchema,
  standingSchema,
  standingStripSchema,
  topicChipSchema,
  whenSchema,
} from "./base";
import { blockViewSchema, nextItemSchema, tileSchema } from "./blocks";

// A story as a peek shows it: what it is, its first line, its latest development, its coverage.
// Before its first edition a story shows its working title, and has no first line.
export const storyGistSchema = z.object({
  id: z.string(),
  title: z.string(),
  // Whether the editor has written it up; until then its page shows its events and claims alone.
  edited: z.boolean(),
  topics: z.array(topicChipSchema),
  status: z.enum(storyStatuses),
  updatedAt: z.number(),
  lead: sentenceViewSchema.nullable(),
  latest: z
    .object({ eventId: z.string(), headline: z.string(), at: z.number() })
    .nullable(),
  strip: standingStripSchema,
});
export type StoryGist = z.infer<typeof storyGistSchema>;

// A story on a card: the gist, the tile drawn as its picture (large on the lead, small on a
// card), and its weight among top stories.
export const storyCardSchema = storyGistSchema.extend({
  template: z.enum(templates).nullable(),
  cover: tileSchema.nullable(),
  smallCover: tileSchema.nullable(),
  weight: z.number(),
});
export type StoryCard = z.infer<typeof storyCardSchema>;

export const eventSectionSchema = z.object({
  id: z.string(),
  storyId: z.string(),
  headline: z.string(),
  when: whenSchema,
  place: z.string().nullable(),
  country: z.string().nullable(),
  background: z.boolean(),
  scheduled: z.boolean(),
  claims: z.array(claimViewSchema),
  strip: standingStripSchema,
});
export type EventSection = z.infer<typeof eventSectionSchema>;

export const checksSummarySchema = z.object({
  checked: z.number(),
  revised: z.array(
    z.object({ text: z.string(), before: z.string(), reason: z.string() })
  ),
  // Changed after publishing, newest first.
  corrected: z.array(
    z.object({
      text: z.string(),
      before: z.string(),
      reason: z.string(),
      at: z.number(),
    })
  ),
});
export type ChecksSummary = z.infer<typeof checksSummarySchema>;

export const storyViewSchema = storyCardSchema.extend({
  // When the server drew it: updates after this are new to the reader.
  now: z.number(),
  standfirst: z.array(sentenceViewSchema),
  blocks: z.array(blockViewSchema),
  // The visual blocks as tiles for the glance grid, in the editor's order.
  glance: z.array(tileSchema),
  events: z.array(eventSectionSchema),
  checks: checksSummarySchema,
  related: z.array(
    z.object({
      id: z.string(),
      title: z.string(),
      via: z.enum(storyLinkTypes),
      // True when this story is the one that follows, is caused by or responds to the other.
      outgoing: z.boolean(),
    })
  ),
  // The entity to centre the graph on from this story, if its web has one.
  graphCenter: z.string().nullable(),
});
export type StoryView = z.infer<typeof storyViewSchema>;

export const feedItemSchema = z.object({
  id: z.string(),
  at: z.number(),
  storyId: z.string(),
  storyTitle: z.string(),
  // A relation update belongs to no one event.
  eventId: z.string().nullable(),
  headline: z.string(),
  change: z.enum(updateKinds),
  figure: z.object({ value: z.string(), measure: z.string() }).nullable(),
  standing: standingSchema,
  sources: z.array(sourceChipSchema),
});
export type FeedItem = z.infer<typeof feedItemSchema>;

// Updates to one story close together in time read as one moment.
export const feedGroupSchema = z.object({
  id: z.string(),
  storyId: z.string(),
  storyTitle: z.string(),
  at: z.number(),
  items: z.array(feedItemSchema),
  // Claims newly corroborated in this moment: told as a count, not one line each.
  corroborated: z.number(),
});
export type FeedGroup = z.infer<typeof feedGroupSchema>;

export const upcomingItemSchema = nextItemSchema.extend({
  storyId: z.string(),
  storyTitle: z.string(),
});
export type UpcomingItem = z.infer<typeof upcomingItemSchema>;

// Where the feed a reader has ends: the oldest update it was drawn from. Updates share a time when
// one write files several, so the ID breaks the tie.
export const feedCursorSchema = z.object({ at: z.number(), id: z.string() });
export type FeedCursor = z.infer<typeof feedCursorSchema>;

// A page of the feed, older than what the reader has: moments, and where the next page starts.
export const feedPageSchema = z.object({
  groups: z.array(feedGroupSchema),
  // Null when there is nothing older.
  next: feedCursorSchema.nullable(),
});
export type FeedPage = z.infer<typeof feedPageSchema>;

// What the ledger did in the last day, told under home's date (design.md §5.2).
export const dayWorkSchema = z.object({
  articles: z.number(),
  outlets: z.number(),
  regions: z.number(),
  claims: z.number(),
  disputed: z.number(),
});
export type DayWork = z.infer<typeof dayWorkSchema>;

export const homeViewSchema = z.object({
  now: z.number(),
  // The lead and the stories beside it.
  top: z.array(storyCardSchema),
  // Further stories, told by headline only.
  more: z.array(storyCardSchema),
  feed: z.array(feedGroupSchema),
  // Where an older page of the feed starts.
  feedNext: feedCursorSchema,
  upcoming: z.array(upcomingItemSchema),
  // Disputes from the heaviest stories, one each: where accounts differ (design.md §5.2).
  disputes: z.array(
    z.object({ storyId: z.string(), storyTitle: z.string(), tile: tileSchema })
  ),
  // Null where the ledger's own records cannot say, as on a fixture ledger.
  day: dayWorkSchema.nullable(),
});
export type HomeView = z.infer<typeof homeViewSchema>;
