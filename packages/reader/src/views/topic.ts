import { storyStatuses } from "@world-ledger/ledger/vocabulary";
import { z } from "zod";

import { sentenceViewSchema } from "./base";
import { blockViewSchema, tileSchema } from "./blocks";
import { feedCursorSchema, feedGroupSchema, storyCardSchema } from "./story";

/** A long arc, assembled by code from its stories. */
export const topicViewSchema = z.object({
  id: z.string(),
  slug: z.string(),
  name: z.string(),
  // The arc summary, from the editor of the story that last changed the topic.
  summary: z.array(sentenceViewSchema),
  status: z.enum(storyStatuses),
  updatedAt: z.number(),
  // When the server drew it: updates after this are new to the reader.
  now: z.number(),
  // The arc, figures over time, key actors and coverage, as blocks for the glance grid and sheets.
  blocks: z.array(blockViewSchema),
  glance: z.array(tileSchema),
  // Developing stories, ranked as home ranks them; settled ones apart.
  stories: z.array(storyCardSchema),
  ended: z.array(storyCardSchema),
  feed: z.array(feedGroupSchema),
  // Where an older page of the feed starts.
  feedNext: feedCursorSchema,
});
export type TopicView = z.infer<typeof topicViewSchema>;
