import { storyStatuses } from "@world-ledger/ledger/vocabulary";
import { z } from "zod";

import { tileSizes } from "../contract";
import {
  claimGistSchema,
  claimViewSchema,
  entityChipSchema,
  evidenceSchema,
  relationViewSchema,
  sentenceViewSchema,
  sourceChipSchema,
  standingSchema,
  whenSchema,
} from "./base";

// Blocks are what a page shows of a subject at a glance and in full: each visual block becomes one
// or more tiles on the glance grid, and opens in full in a sheet.

const caption = z.string();
// The size an editor asked for, if any.
const size = z.enum(tileSizes).nullable();

export const timelineEntrySchema = z.object({
  eventId: z.string(),
  storyId: z.string(),
  when: whenSchema,
  headline: z.string(),
  place: z.string().nullable(),
  background: z.boolean(),
  scheduled: z.boolean(),
  standing: standingSchema,
  sources: z.number(),
});
export type TimelineEntry = z.infer<typeof timelineEntrySchema>;

export const seriesPointSchema = z.object({
  at: z.number(),
  value: z.number(),
  upper: z.number().nullable(),
  claimId: z.string(),
  standing: standingSchema,
});
export type SeriesPoint = z.infer<typeof seriesPointSchema>;

export const nextItemSchema = z.object({
  at: z.string(),
  precision: z.enum(["day", "week", "month"]),
  label: z.string(),
  standing: standingSchema,
  claimIds: z.array(z.string()),
});
export type NextItem = z.infer<typeof nextItemSchema>;

export const accountSchema = z.object({
  party: z.string(),
  claim: claimViewSchema,
});

export const quoteViewSchema = evidenceSchema.extend({
  claimId: z.string(),
  storyId: z.string(),
  eventId: z.string(),
  standing: standingSchema,
});
export type QuoteView = z.infer<typeof quoteViewSchema>;

export const placeMarkSchema = z.object({
  entityId: z.string(),
  label: z.string(),
  coords: z.tuple([z.number(), z.number()]),
  eventIds: z.array(z.string()),
  standing: standingSchema,
});
export type PlaceMark = z.infer<typeof placeMarkSchema>;

export const outletSchema = z.object({
  source: sourceChipSchema,
  documents: z.number(),
  claims: z.number(),
});
export type Outlet = z.infer<typeof outletSchema>;

// A story on a topic's arc: when it began, when it last moved, and how it stands now.
export const arcStorySchema = z.object({
  id: z.string(),
  title: z.string(),
  start: z.number(),
  end: z.number(),
  status: z.enum(storyStatuses),
  events: z.number(),
});
export type ArcStory = z.infer<typeof arcStorySchema>;

export const newsItemSchema = z.object({
  id: z.string(),
  title: z.string(),
  role: z.string(),
  updatedAt: z.number(),
});
export type NewsItem = z.infer<typeof newsItemSchema>;

export const trackRecordSchema = z.object({
  total: z.number(),
  counts: z.record(standingSchema, z.number()),
  // A few of the claims behind each count, newest first.
  examples: z.record(standingSchema, z.array(claimGistSchema)),
});
export type TrackRecord = z.infer<typeof trackRecordSchema>;

export const keyFiguresBlock = z.object({
  kind: z.literal("key_figures"),
  caption,
  items: z.array(z.object({ label: z.string(), claim: claimViewSchema })),
});
export const seriesBlock = z.object({
  kind: z.literal("figures_over_time"),
  caption,
  size,
  measure: z.string(),
  series: z.array(
    z.object({
      name: z.string(),
      partyId: z.string().nullable(),
      points: z.array(seriesPointSchema),
    })
  ),
});
export const timelineBlock = z.object({
  kind: z.literal("timeline"),
  caption,
  size,
  entries: z.array(timelineEntrySchema),
});
export const nextBlock = z.object({
  kind: z.literal("whats_next"),
  caption,
  size,
  items: z.array(nextItemSchema),
});
export const rivalsBlock = z.object({
  kind: z.literal("rival_accounts"),
  caption,
  size,
  disputes: z.array(
    z.object({ question: z.string(), accounts: z.array(accountSchema) })
  ),
});
export const quotesBlock = z.object({
  kind: z.literal("quotes"),
  caption,
  size,
  quotes: z.array(quoteViewSchema),
});
export const mapBlock = z.object({
  kind: z.literal("map"),
  caption,
  size,
  places: z.array(placeMarkSchema),
});
export const actorsBlock = z.object({
  kind: z.literal("actors"),
  caption,
  size,
  // The entity the web is drawn around, if any.
  center: z.string().nullable(),
  nodes: z.array(entityChipSchema),
  edges: z.array(relationViewSchema),
});
export const factsBlock = z.object({
  kind: z.literal("facts"),
  title: z.string(),
  sentences: z.array(sentenceViewSchema),
});
export const analysisBlock = z.object({
  kind: z.literal("analysis"),
  sentences: z.array(sentenceViewSchema),
});
export const sourcesBlock = z.object({
  kind: z.literal("sources"),
  outlets: z.array(outletSchema),
  silentBlocs: z.array(z.string()),
});
export const arcBlock = z.object({
  kind: z.literal("arc"),
  caption,
  size,
  stories: z.array(arcStorySchema),
});
export const newsBlock = z.object({
  kind: z.literal("news"),
  caption,
  stories: z.array(newsItemSchema),
});
export const recordBlock = z.object({
  kind: z.literal("record"),
  caption,
  // Whose record it is.
  name: z.string(),
  record: trackRecordSchema,
});

export const blockViewSchema = z.discriminatedUnion("kind", [
  keyFiguresBlock,
  seriesBlock,
  timelineBlock,
  nextBlock,
  rivalsBlock,
  quotesBlock,
  mapBlock,
  actorsBlock,
  factsBlock,
  analysisBlock,
  sourcesBlock,
  arcBlock,
  newsBlock,
  recordBlock,
]);
export type BlockView = z.infer<typeof blockViewSchema>;
export type BlockOf<K extends BlockView["kind"]> = Extract<
  BlockView,
  { kind: K }
>;

// What one tile draws: a whole visual block, or one item split out of a block.
export const tileContentSchema = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("figure"),
    label: z.string(),
    claim: claimViewSchema,
  }),
  seriesBlock,
  timelineBlock,
  nextBlock,
  z.object({
    kind: z.literal("dispute"),
    caption,
    question: z.string(),
    accounts: z.array(accountSchema),
  }),
  z.object({ kind: z.literal("quote"), caption, quote: quoteViewSchema }),
  mapBlock,
  actorsBlock,
  z.object({
    kind: z.literal("coverage"),
    outlets: z.array(outletSchema),
    silentBlocs: z.array(z.string()),
  }),
  arcBlock,
  newsBlock,
  recordBlock,
]);
export type TileContent = z.infer<typeof tileContentSchema>;
export type TileKind = TileContent["kind"];
export type TileOf<K extends TileKind> = Extract<TileContent, { kind: K }>;

export const tileSchema = z.object({
  id: z.string(),
  // The block it draws, opened in full from the tile.
  block: z.number(),
  // Allowed sizes, preferred first.
  sizes: z.array(z.enum(tileSizes)),
  content: tileContentSchema,
});
export type Tile = z.infer<typeof tileSchema>;
