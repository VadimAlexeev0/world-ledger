import { z } from "zod";

import { refSchema, standingSchema, whenSchema } from "./base";

// What search finds, in the order the results page groups it.
export const searchKinds = ["story", "entity", "event", "claim"] as const;
export type SearchKind = (typeof searchKinds)[number];

export const searchHitSchema = z.object({
  ref: refSchema,
  title: z.string(),
  // What it is, or where it belongs: "Story", a Wikidata line, the story an event is part of.
  subtitle: z.string(),
  image: z.string().nullable(),
  // Claims and events show how they stand.
  standing: standingSchema.nullable(),
  // When it happened or last moved, no finer than the record knows it.
  when: whenSchema.nullable(),
});
export type SearchHit = z.infer<typeof searchHitSchema>;

export const searchViewSchema = z.object({
  query: z.string(),
  groups: z.array(
    z.object({
      kind: z.enum(searchKinds),
      hits: z.array(searchHitSchema),
      // How many matched in all, of which `hits` shows the best.
      total: z.number(),
    })
  ),
});
export type SearchView = z.infer<typeof searchViewSchema>;
