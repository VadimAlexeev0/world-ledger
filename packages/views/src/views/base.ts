import {
  claimRelationKinds,
  quantityBounds,
  stances,
  timePrecisions,
} from "@world-ledger/domain/vocabulary";
import { z } from "zod";

import { checkSchema } from "../contract";
import { standings } from "../standing";

// Views are what reader screens render, platform-neutral: web and native draw the same views, and
// the API validates every view it serves against these schemas. Types are inferred from them, so
// the schema and the type can never disagree.

export const standingSchema = z.enum(standings);

export const whenSchema = z.object({
  at: z.number(),
  precision: z.enum(timePrecisions),
});
export type When = z.infer<typeof whenSchema>;

export const sourceChipSchema = z.object({
  id: z.string(),
  name: z.string(),
  bloc: z.string(),
  kind: z.string(),
});
export type SourceChip = z.infer<typeof sourceChipSchema>;

export const partySchema = z.object({
  label: z.string(),
  entityId: z.string().nullable(),
  // The party's Wikidata face, when it is an entity with one.
  image: z.string().nullable(),
});
export type Party = z.infer<typeof partySchema>;

// A reference carries where its record lives, so a link can be drawn without another lookup: an
// event is a section of its story, a claim sits in its event.
export const refSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("entity"), id: z.string() }),
  z.object({ type: z.literal("story"), id: z.string() }),
  z.object({
    type: z.literal("event"),
    id: z.string(),
    storyId: z.string(),
  }),
  z.object({
    type: z.literal("claim"),
    id: z.string(),
    storyId: z.string(),
    eventId: z.string(),
  }),
  // A relation is seen in the graph, centred on its subject.
  z.object({
    type: z.literal("relation"),
    id: z.string(),
    subjectId: z.string(),
  }),
]);
export type Ref = z.infer<typeof refSchema>;
export type RefType = Ref["type"];

export const segmentSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("text"), text: z.string() }),
  z.object({ kind: z.literal("ref"), text: z.string(), ref: refSchema }),
]);
export type Segment = z.infer<typeof segmentSchema>;

export const evidenceSchema = z.object({
  assertionId: z.string(),
  party: partySchema,
  stance: z.enum(stances),
  quote: z.string(),
  translation: z.string().nullable(),
  // The quote's language, when it is not English.
  language: z.string().nullable(),
  source: sourceChipSchema,
  url: z.string(),
  publishedAt: z.number().nullable(),
  relay: z.array(z.string()),
});
export type Evidence = z.infer<typeof evidenceSchema>;

export const claimQuantitySchema = z.object({
  value: z.number(),
  upper: z.number().nullable(),
  bound: z.enum(quantityBounds),
  measure: z.string(),
});

export const claimViewSchema = z.object({
  id: z.string(),
  proposition: z.string(),
  standing: standingSchema,
  modality: z.string(),
  central: z.boolean(),
  selfAttested: z.boolean(),
  when: whenSchema.nullable(),
  quantity: claimQuantitySchema.nullable(),
  eventId: z.string(),
  storyId: z.string(),
  evidence: z.array(evidenceSchema),
  asserters: z.array(partySchema),
  deniers: z.array(partySchema),
  sources: z.array(sourceChipSchema),
  rivals: z.array(
    z.object({ claimId: z.string(), kind: z.enum(claimRelationKinds) })
  ),
});
export type ClaimView = z.infer<typeof claimViewSchema>;

// A claim told in one line, where its evidence is one more step away.
export const claimGistSchema = z.object({
  id: z.string(),
  proposition: z.string(),
  standing: standingSchema,
  storyId: z.string(),
  eventId: z.string(),
});
export type ClaimGist = z.infer<typeof claimGistSchema>;

export const sentenceViewSchema = z.object({
  segments: z.array(segmentSchema),
  standing: standingSchema,
  claimIds: z.array(z.string()),
  sources: z.array(sourceChipSchema),
  check: checkSchema,
});
export type SentenceView = z.infer<typeof sentenceViewSchema>;

export const standingStripSchema = z.object({
  counts: z.record(standingSchema, z.number()),
  // Disagreements, not disputed claims: the terms of one denied document are one point (design.md §3).
  disputes: z.number(),
  blocs: z.array(z.object({ bloc: z.string(), sources: z.number() })),
  sources: z.number(),
  documents: z.number(),
});
export type StandingStrip = z.infer<typeof standingStripSchema>;

export const entityChipSchema = z.object({
  id: z.string(),
  name: z.string(),
  type: z.string(),
  image: z.string().nullable(),
});
export type EntityChip = z.infer<typeof entityChipSchema>;

export const relationViewSchema = z.object({
  id: z.string(),
  subject: entityChipSchema,
  // A listed relation type, or a type an editor proposed.
  type: z.string(),
  object: entityChipSchema,
  validFrom: z.string().nullable(),
  validTo: z.string().nullable(),
  standing: standingSchema,
  claimIds: z.array(z.string()),
  disputedBy: z.array(z.string()),
  proposed: z.boolean(),
  // Where the tie comes from: the claims that state it, or reference data (architecture.md §6).
  basis: z.enum(["claims", "wikidata", "sources"]).default("claims"),
  // The Wikidata fact that states the tie, or gave its end: `Q…/P…`.
  factId: z.string().nullable().default(null),
  // When its latest backing claim places it, for a tie with no end: "2008".
  lastStated: z.string().nullable().default(null),
  // Over by the page's date: ended, or last stated more than a year before it.
  past: z.boolean().default(false),
});
export type RelationView = z.infer<typeof relationViewSchema>;

export const topicChipSchema = z.object({ id: z.string(), name: z.string() });
export type TopicChip = z.infer<typeof topicChipSchema>;
