import { z } from "zod";

import { relationStances } from "../vocabulary";

// What the entity editor submits (ARCHITECTURE.md §6, AGENT-LOOP-PLAN.md §6.3): upkeep of its
// relations and identity, then a profile of sentences citing claims and Wikidata facts, then a
// self-check. Code checks every reference, date and size (check-upkeep.ts, check-profile.ts).

// A date as reports and Wikidata give one, cut to what is known: "2015", "2026-10", "2026-10-17".
export const RELATION_DATE =
  /^\d{4}(?:-(?:0[1-9]|1[0-2])(?:-(?:0[1-9]|[12]\d|3[01]))?)?$/u;

const relationDate = z
  .string()
  .nullish()
  .describe(
    '"YYYY", "YYYY-MM" or "YYYY-MM-DD", as far as the evidence dates it'
  );

const datedBy = z
  .array(z.string())
  .default([])
  .describe(
    "The claim IDs or Wikidata fact IDs (Q…/P…) that give the dates; needed when from or to is set"
  );

export const backingSchema = z.object({
  claim: z.string().describe("A claim ID (cl_…)"),
  stance: z
    .enum(relationStances)
    .describe("backs: the claim states the relation; disputes: it denies it"),
});
export type Backing = z.infer<typeof backingSchema>;

export const relationUpdateSchema = z.object({
  relation: z.string().describe("The relation's ID (rel_…)"),
  from: relationDate.describe("When it began; omit to leave as it is"),
  to: relationDate.describe("When it ended; omit while it holds"),
  dated_by: datedBy,
  add_backing: z.array(backingSchema).default([]),
  drop_backing: z
    .array(z.string())
    .default([])
    .describe("Claim IDs that do not state this relation"),
});
export type RelationUpdate = z.infer<typeof relationUpdateSchema>;

export const newRelationSchema = z.object({
  subject: z.string().describe("An entity ID (ent_…)"),
  type: z.string().min(1),
  object: z.string().describe("An entity ID (ent_…)"),
  from: relationDate,
  to: relationDate,
  dated_by: datedBy,
  backing: z.array(backingSchema).min(1),
  reason: z
    .string()
    .nullish()
    .describe("Only for a type outside the list: why none of them fits"),
});
export type NewRelation = z.infer<typeof newRelationSchema>;

export const duplicateSchema = z.object({
  entity: z.string().describe("The ID of the entity that is the same thing"),
  reason: z.string().min(1).describe("Why they are one thing, in a sentence"),
});
export type DuplicateProposal = z.infer<typeof duplicateSchema>;

export const editorMarkerSchema = z.object({
  subject: z.string().describe("A ledger ID: rel_…, ent_… or cl_…"),
  reason: z.string().min(1),
  priority: z.number().int().min(1).max(3).default(2),
});
export type EditorMarker = z.infer<typeof editorMarkerSchema>;

export const upkeepSchema = z.object({
  relations: z
    .array(relationUpdateSchema)
    .default([])
    .describe("Only the relations that need a change"),
  new_relations: z.array(newRelationSchema).default([]),
  qid: z
    .string()
    .nullish()
    .describe("Only when the entity has no Wikidata ID: the item that is it"),
  duplicates: z.array(duplicateSchema).default([]),
  markers: z
    .array(editorMarkerSchema)
    .default([])
    .describe("Anything wrong that is not yours to fix, for the auditor"),
});
export type UpkeepSubmission = z.infer<typeof upkeepSchema>;

export const profileSentenceSchema = z.object({
  text: z
    .string()
    .min(1)
    .describe("One sentence; link a name on its first mention as [label](ID)"),
  cites: z
    .array(z.string())
    .min(1)
    .describe("The claim IDs it rests on, and any Wikidata fact IDs (Q…/P…)"),
});
export type ProfileSentence = z.infer<typeof profileSentenceSchema>;

export const profileSchema = z.object({
  description: z
    .string()
    .nullish()
    .describe(
      "One line saying what it is, for a reader who has never heard of it; omit to keep the current one"
    ),
  profile: z.array(profileSentenceSchema).min(1),
});
export type ProfileSubmission = z.infer<typeof profileSchema>;

// One flat object, not a union: a tool's parameters must be an object at the top (reader.ts).
export const entityCheckSchema = z.object({
  verdict: z.enum(["confirm", "fix"]),
  reason: z
    .string()
    .min(1)
    .optional()
    .describe("For a fix: what was wrong, in at most 12 words"),
  profile: profileSchema
    .optional()
    .describe("For a fix: the whole corrected profile"),
  upkeep: upkeepSchema
    .optional()
    .describe("For a fix: the whole corrected upkeep"),
});
export type EntityCheckSubmission = z.infer<typeof entityCheckSchema>;

// The edition as the ledger stores it and the reader draws it (packages/reader contract.ts): each
// sentence with what it cites and how the self-check left it.
export const sentenceCheckSchema = z.discriminatedUnion("status", [
  z.object({ status: z.literal("confirmed") }),
  z.object({
    status: z.literal("revised"),
    reason: z.string(),
    before: z.string(),
  }),
]);
export type SentenceCheck = z.infer<typeof sentenceCheckSchema>;

export const editionSentenceSchema = z.object({
  text: z.string().min(1),
  cites: z.array(z.string()).min(1),
  check: sentenceCheckSchema,
});
export type EditionSentence = z.infer<typeof editionSentenceSchema>;

export const entityEditionSchema = z.object({
  profile: z.array(editionSentenceSchema).min(1),
});
export type EntityEdition = z.infer<typeof entityEditionSchema>;
