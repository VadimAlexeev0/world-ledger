import { storyStatuses } from "@world-ledger/ledger/vocabulary";
import { z } from "zod";

import { sentenceViewSchema } from "./base";
import { blockViewSchema, tileSchema } from "./blocks";
import { feedGroupSchema, storyCardSchema } from "./story";

/** A long arc, assembled by code from its stories. */
export const topicViewSchema = z.object({
  id: z.string(),
  slug: z.string(),
  name: z.string(),
  // The arc summary, from the editor of the story that last changed the topic.
  summary: z.array(sentenceViewSchema),
  status: z.enum(storyStatuses),
  updatedAt: z.number(),
  // The arc, figures over time, key actors and coverage, as blocks for the glance grid and sheets.
  blocks: z.array(blockViewSchema),
  glance: z.array(tileSchema),
  // Developing stories, ranked as home ranks them; settled ones apart.
  stories: z.array(storyCardSchema),
  ended: z.array(storyCardSchema),
  feed: z.array(feedGroupSchema),
});
export type TopicView = z.infer<typeof topicViewSchema>;
