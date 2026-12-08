import { z } from "zod";

import { claimViewSchema, entityChipSchema, relationViewSchema } from "./base";
import { eventSectionSchema, storyGistSchema } from "./story";

// MAX_SENTENCE_CLAIMS bounds what one sentence peek asks the server for.
const MAX_SENTENCE_CLAIMS = 24;

/** What a peek asks for: a record by its ID, or the claims behind one sentence. */
export const peekTargetSchema = z.discriminatedUnion("type", [
  z.object({
    type: z.enum(["entity", "story", "event", "claim", "relation"]),
    id: z.string().min(1),
  }),
  z.object({
    type: z.literal("sentence"),
    claimIds: z.array(z.string().min(1)).min(1).max(MAX_SENTENCE_CLAIMS),
  }),
]);
export type PeekTarget = z.infer<typeof peekTargetSchema>;

export const peekSchema = z.discriminatedUnion("type", [
  z.object({
    type: z.literal("entity"),
    entity: entityChipSchema,
    line: z.string().nullable(),
    stories: z.number(),
    relations: z.array(relationViewSchema),
  }),
  z.object({ type: z.literal("story"), story: storyGistSchema }),
  z.object({
    type: z.literal("event"),
    section: eventSectionSchema,
    storyTitle: z.string(),
  }),
  z.object({ type: z.literal("claim"), claim: claimViewSchema }),
  z.object({ type: z.literal("sentence"), claims: z.array(claimViewSchema) }),
  z.object({
    type: z.literal("relation"),
    relation: relationViewSchema,
    backing: z.array(claimViewSchema),
    disputing: z.array(claimViewSchema),
  }),
]);
export type Peek = z.infer<typeof peekSchema>;
