import { z } from "zod";

import {
  entityChipSchema,
  relationViewSchema,
  sentenceViewSchema,
} from "./base";
import {
  blockViewSchema,
  newsItemSchema,
  tileSchema,
  timelineEntrySchema,
  trackRecordSchema,
} from "./blocks";

export const entityViewSchema = entityChipSchema.extend({
  qid: z.string().nullable(),
  description: z.string().nullable(),
  wikidataDescription: z.string().nullable(),
  // The line under the name, picked by kind (writing.md §2).
  line: z.string().nullable(),
  coords: z.tuple([z.number(), z.number()]).nullable(),
  profile: z.array(sentenceViewSchema),
  stories: z.array(newsItemSchema),
  relations: z.array(relationViewSchema),
  timeline: z.array(timelineEntrySchema.extend({ storyTitle: z.string() })),
  trackRecord: trackRecordSchema.nullable(),
  // Relations, in the news, track record and timeline, as blocks for the glance grid and sheets.
  blocks: z.array(blockViewSchema),
  glance: z.array(tileSchema),
});
export type EntityView = z.infer<typeof entityViewSchema>;

export const graphNodeSchema = entityChipSchema.extend({
  degree: z.number(),
});
export type GraphNode = z.infer<typeof graphNodeSchema>;

/** The web of relations around one entity, out to a few steps. */
export const graphViewSchema = z.object({
  center: entityChipSchema.extend({ line: z.string().nullable() }),
  depth: z.number(),
  nodes: z.array(graphNodeSchema),
  edges: z.array(relationViewSchema),
  // Where each entity settled, in the layout's own units, worked out on the server: too costly for
  // a phone past a few dozen entities (design.md §11.3). The page fits them to its box.
  positions: z.record(z.string(), z.object({ x: z.number(), y: z.number() })),
});
export type GraphView = z.infer<typeof graphViewSchema>;
