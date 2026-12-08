import { storyTemplates } from "@world-ledger/domain/vocabulary";
import type { StoryTemplate } from "@world-ledger/domain/vocabulary";
import { z } from "zod";

// What the story and entity editors write. Every sentence cites the records it rests on; code
// checks each citation and computes everything else a reader sees from the cited records.

export const templates = storyTemplates;
export type Template = StoryTemplate;

export { relationTypes } from "@world-ledger/domain/vocabulary";
export type { RelationType } from "@world-ledger/domain/vocabulary";

// The final review turn: the model reread its line against the evidence and kept or changed it.
// A sentence changed after publishing, by the auditor or the owner, is corrected, with its date.
export const checkSchema = z.discriminatedUnion("status", [
  z.object({ status: z.literal("confirmed") }),
  z.object({
    status: z.literal("revised"),
    reason: z.string(),
    before: z.string(),
  }),
  z.object({
    status: z.literal("corrected"),
    reason: z.string(),
    before: z.string(),
    at: z.number(),
  }),
]);

export type Check = z.infer<typeof checkSchema>;

// One sentence of prose. Names link inline as [label](id); cites are the claims it rests on.
export const sentenceSchema = z.object({
  text: z.string().min(1),
  cites: z.array(z.string()).min(1),
  check: checkSchema,
});

export type Sentence = z.infer<typeof sentenceSchema>;

const caption = z.string().min(1);

// Tile sizes on the story's glance grid: small (1×1), medium (2×1), large (2×2), wide (full ×
// 1) and extra large (full × 2). An editor may ask for one; code keeps it only where the kind
// can be drawn at that size, and otherwise sizes the tile by how much it holds.
export const tileSizes = ["S", "M", "L", "W", "XL"] as const;

export type TileSize = (typeof tileSizes)[number];

const size = z.enum(tileSizes).optional();

export const blockSchema = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("key_figures"),
    caption,
    items: z.array(z.object({ claimId: z.string(), label: z.string() })),
  }),
  z.object({
    kind: z.literal("figures_over_time"),
    caption,
    size,
    measure: z.string(),
    series: z.array(
      z.object({
        name: z.string(),
        partyId: z.string().nullable(),
        claimIds: z.array(z.string()).min(1),
      })
    ),
  }),
  z.object({
    kind: z.literal("timeline"),
    caption,
    size,
    eventIds: z.array(z.string()).min(1),
  }),
  z.object({
    kind: z.literal("whats_next"),
    caption,
    size,
    items: z.array(
      z.object({
        at: z.string(),
        precision: z.enum(["day", "week", "month"]),
        label: z.string(),
        cites: z.array(z.string()).min(1),
      })
    ),
  }),
  z.object({
    kind: z.literal("rival_accounts"),
    caption,
    size,
    disputes: z.array(
      z.object({
        question: z.string(),
        accounts: z
          .array(z.object({ claimId: z.string(), party: z.string() }))
          .min(2),
      })
    ),
  }),
  z.object({
    kind: z.literal("quotes"),
    caption,
    size,
    assertionIds: z.array(z.string()).min(1),
  }),
  z.object({
    kind: z.literal("map"),
    caption,
    size,
    places: z.array(
      z.object({
        entityId: z.string(),
        label: z.string(),
        eventIds: z.array(z.string()),
      })
    ),
  }),
  z.object({
    kind: z.literal("actors"),
    caption,
    size,
    entityIds: z.array(z.string()).min(2),
    relationIds: z.array(z.string()),
  }),
  z.object({
    kind: z.literal("facts"),
    title: z.string(),
    sentences: z.array(sentenceSchema).min(1),
  }),
  z.object({
    kind: z.literal("analysis"),
    sentences: z.array(sentenceSchema).min(1),
  }),
  z.object({ kind: z.literal("sources") }),
]);

export type Block = z.infer<typeof blockSchema>;
export type BlockKind = Block["kind"];

export const storyEditorialSchema = z.object({
  id: z.string(),
  title: z.string().min(1),
  template: z.enum(templates),
  status: z.enum(["developing", "settled"]),
  // Weight among top stories, on top of what code measures: 1 (minor) to 5 (defining).
  significance: z.number().int().min(1).max(5),
  standfirst: z.array(sentenceSchema).min(1),
  // In reading order; the first is the lead, also drawn small on the story's card.
  blocks: z.array(blockSchema).min(1),
  // A shorter headline per event for the story's timeline, where the filed one is long.
  eventHeadlines: z.record(z.string(), z.string()),
});

export type StoryEditorial = z.infer<typeof storyEditorialSchema>;

// An edition's body as the ledger stores it: the subject's ID lives on the edition row.
export const storyEditionSchema = storyEditorialSchema.omit({ id: true });

export const entityEditorialSchema = z.object({
  id: z.string(),
  profile: z.array(sentenceSchema).min(1),
});

export type EntityEditorial = z.infer<typeof entityEditorialSchema>;

export const entityEditionSchema = entityEditorialSchema.omit({ id: true });

// A topic's arc summary, written by the story editor of the story that last changed it materially.
export const topicEditorialSchema = z.object({
  id: z.string(),
  summary: z.array(sentenceSchema).min(1),
});

export type TopicEditorial = z.infer<typeof topicEditorialSchema>;

export const topicEditionSchema = topicEditorialSchema.omit({ id: true });

/** The current edition of each story, entity and topic a view reads. */
export interface Editorial {
  stories: StoryEditorial[];
  entities: EntityEditorial[];
  topics: TopicEditorial[];
}
