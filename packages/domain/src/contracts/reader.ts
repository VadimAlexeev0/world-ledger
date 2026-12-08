import { z } from "zod";

import {
  claimRelationKinds,
  entityRoles,
  entityTypes,
  highImpactKinds,
  impacts,
  modalities,
  quantityBounds,
  relationStances,
  stances,
  timePrecisions,
} from "../vocabulary";

// What the reader agent submits for one document (architecture.md §6). Keys like "e1", "o1" and
// "c1" are the model's own handles within the submission; code maps them to ledger IDs.

const key = (prefix: string) =>
  z.string().regex(new RegExp(`^${prefix}\\d+$`, "u"), `a key like ${prefix}1`);

const entityKey = key("e");
const occurrenceKey = key("o");
const claimKey = key("c");

// A time as reports give it: "2026-10-17", "2026-10", "2026", or a datetime with "T".
export const whenSchema = z.object({
  date: z
    .string()
    .describe("ISO 8601 date or datetime, as precise as the source"),
  precision: z.enum(timePrecisions),
});
export type When = z.infer<typeof whenSchema>;

export const citeSchema = z.object({
  sentences: z
    .array(z.number().int().positive())
    .min(1)
    .describe(
      "The numbers of the consecutive sentences that carry it, e.g. [14] or [14, 15]"
    ),
  quote: z
    .string()
    .nullish()
    .describe(
      "Optional: the exact words inside those sentences, when only part of them carries it"
    ),
});

export const scopeSchema = z.object({
  in_scope: z.boolean(),
  reason: z.string().min(1).describe("One short sentence"),
});
export type ScopeSubmission = z.infer<typeof scopeSchema>;

export const readEntitySchema = z.object({
  key: entityKey,
  // A roster ID when the document means that entity; null when it is not in the roster.
  ref: z.string().nullish(),
  surface: z
    .string()
    .min(1)
    .describe("The name exactly as this document writes it"),
  name: z.string().min(1).describe("The full name a news report would use"),
  type: z.enum(entityTypes),
  description: z
    .string()
    .nullish()
    .describe("For a new entity: what it is, in a few words"),
});

export const participantSchema = z.object({
  entity: entityKey,
  role: z.enum(entityRoles),
});

export const occurrenceSchema = z.object({
  key: occurrenceKey,
  headline: z
    .string()
    .min(1)
    .describe("About 8 words, present tense, one development"),
  type: z.string().describe("A taxonomy type such as conflict.drone"),
  when: whenSchema,
  place: entityKey.nullish().describe("The entity key of where it happened"),
  country: z
    .string()
    .regex(/^[A-Z]{2}$/u)
    .nullish()
    .describe("ISO 3166-1 alpha-2 code of the country where it happened"),
  part_of: occurrenceKey
    .nullish()
    .describe(
      "The occurrence this is a part, reaction or immediate follow-up of; code merges it there"
    ),
  participants: z.array(participantSchema).default([]),
  scheduled: z.boolean().default(false).describe("Planned and not yet begun"),
  background: z
    .boolean()
    .default(false)
    .describe("Recalled as context, not reported as news in this document"),
  impact: z.enum(impacts),
});

export const assertionSchema = z.object({
  actor: entityKey
    .nullish()
    .describe("The entity key of who asserts it, if it is an entity"),
  actor_label: z
    .string()
    .min(1)
    .describe(
      "Who asserts it, as the document names them: 'the health ministry', 'officials'"
    ),
  via: z
    .array(z.string())
    .default([])
    .describe(
      "Who relayed it before this outlet, nearest the actor first, e.g. ['Reuters']; left out when none"
    ),
  stance: z.enum(stances),
  cite: citeSchema,
  english: z
    .string()
    .nullish()
    .describe(
      "An English translation of the cited text when the document is not in English"
    ),
});

export const quantitySchema = z.object({
  value: z.number(),
  upper: z.number().nullish(),
  bound: z.enum(quantityBounds),
  measure: z
    .string()
    .min(1)
    .describe("What is counted, in a few words: 'people killed'"),
});

export const readClaimSchema = z.object({
  key: claimKey,
  occurrence: occurrenceKey,
  proposition: z
    .string()
    .min(1)
    .describe(
      "What is claimed, without who claims it, in the source's own terms"
    ),
  modality: z.enum(modalities),
  central: z.boolean().default(false).describe("The document leads with it"),
  self_attested: z
    .boolean()
    .default(false)
    .describe(
      "It is that the asserting party itself said, decided or did something"
    ),
  high_impact: z.enum(highImpactKinds).nullish(),
  quantity: quantitySchema.nullish(),
  when: whenSchema.nullish(),
  assertions: z.array(assertionSchema).min(1),
});

export const claimLinkSchema = z.object({
  claim: claimKey,
  other: claimKey,
  kind: z.enum(claimRelationKinds),
});

export const statedRelationSchema = z.object({
  subject: entityKey,
  type: z.string().min(1),
  object: entityKey,
  since: z
    .string()
    .nullish()
    .describe("When it began, as the document dates its start"),
  until: z
    .string()
    .nullish()
    .describe("When it ended, as the document dates its end"),
  claim: claimKey.describe("The claim that states it"),
  stance: z.enum(relationStances),
  reason: z
    .string()
    .nullish()
    .describe(
      "Only for a type outside the list: why none of the listed types fits"
    ),
});

export const readSchema = z.object({
  entities: z.array(readEntitySchema).default([]),
  occurrences: z.array(occurrenceSchema).default([]),
  claims: z.array(readClaimSchema).default([]),
  claim_links: z.array(claimLinkSchema).default([]),
  relations: z.array(statedRelationSchema).default([]),
});
export type ReadSubmission = z.infer<typeof readSchema>;

// The read comes in parts, so no answer has to be long: each part adds to the earlier ones and may
// use their keys; the last says done.
export const readPartSchema = readSchema.extend({
  done: z
    .boolean()
    .optional()
    .describe(
      "true on the part that completes the document; false while sentences remain"
    ),
});
export type ReadPart = z.infer<typeof readPartSchema>;

export const fileEntitySchema = z.discriminatedUnion("decision", [
  z.object({
    key: entityKey,
    decision: z.literal("existing"),
    ref: z.string().describe("The ledger entity it is"),
  }),
  z.object({
    key: entityKey,
    decision: z.literal("new"),
    qid: z
      .string()
      .regex(/^Q\d+$/u)
      .nullable()
      .describe("Its Wikidata ID when a search found it, else null"),
  }),
]);

export const fileOccurrenceSchema = z.discriminatedUnion("decision", [
  z.object({
    key: occurrenceKey,
    decision: z.literal("attach"),
    event: z.string().describe("The ledger event it is"),
  }),
  z.object({
    key: occurrenceKey,
    decision: z.literal("new_event"),
    story: z.string().describe("The ledger story it belongs to"),
  }),
  z.object({
    key: occurrenceKey,
    decision: z.literal("new_story"),
    // Opening a story: its working title. Joining another occurrence's new story: with, instead.
    story_title: z
      .string()
      .min(1)
      .nullish()
      .describe(
        "A working title for the story this opens: actor, action, about 10 words"
      ),
    with: occurrenceKey
      .nullish()
      .describe(
        "Instead of a title: the occurrence of this document whose new story this joins"
      ),
  }),
]);

export const fileClaimSchema = z.discriminatedUnion("decision", [
  z.object({
    key: claimKey,
    decision: z.literal("same_as"),
    claim: z.string().describe("The ledger claim with the same proposition"),
  }),
  z.object({
    key: claimKey,
    decision: z.literal("new"),
    rivals: z
      .array(
        z.object({
          claim: z.string(),
          kind: z.enum(claimRelationKinds),
        })
      )
      .default([])
      .describe("Ledger claims it contradicts, competes with or refines"),
  }),
]);

export const fileRelationSchema = z.discriminatedUnion("decision", [
  z.object({
    index: z.number().int().nonnegative(),
    decision: z.literal("existing"),
    relation: z.string(),
  }),
  z.object({
    index: z.number().int().nonnegative(),
    decision: z.literal("new"),
  }),
]);

export const fileUpdateSchema = z.object({
  occurrence: occurrenceKey,
  headline: z
    .string()
    .min(1)
    .describe("States the development itself, about 10 words"),
  claims: z.array(claimKey).min(1),
});

export const modelMarkerSchema = z.object({
  subject: z
    .string()
    .describe("A key from this document (o1, c1, e1) or a ledger ID"),
  reason: z.string().min(1),
  priority: z.number().int().min(1).max(3),
});

export const fileSchema = z.object({
  entities: z.array(fileEntitySchema).default([]),
  occurrences: z.array(fileOccurrenceSchema).default([]),
  claims: z.array(fileClaimSchema).default([]),
  relations: z.array(fileRelationSchema).default([]),
  updates: z.array(fileUpdateSchema).default([]),
  markers: z.array(modelMarkerSchema).default([]),
});
export type FileSubmission = z.infer<typeof fileSchema>;

// The self-check fixes by patch, never by resubmitting the record: items given replace those with
// the same key (or are added), keys in remove are deleted, and filing decisions replace by key.
export const readPatchSchema = z.object({
  entities: z.array(readEntitySchema).default([]),
  occurrences: z.array(occurrenceSchema).default([]),
  claims: z.array(readClaimSchema).default([]),
  claim_links: z
    .array(claimLinkSchema)
    .nullish()
    .describe("When given, the whole corrected list"),
  relations: z
    .array(statedRelationSchema)
    .nullish()
    .describe("When given, the whole corrected list"),
  remove: z.array(z.string()).default([]).describe("Keys of items to delete"),
});
export type ReadPatch = z.infer<typeof readPatchSchema>;

export const filePatchSchema = z.object({
  entities: z.array(fileEntitySchema).default([]),
  occurrences: z.array(fileOccurrenceSchema).default([]),
  claims: z.array(fileClaimSchema).default([]),
  relations: z.array(fileRelationSchema).default([]),
  updates: z
    .array(fileUpdateSchema)
    .nullish()
    .describe("When given, the whole corrected list"),
  markers: z
    .array(modelMarkerSchema)
    .nullish()
    .describe("When given, the whole corrected list"),
});
export type FilePatch = z.infer<typeof filePatchSchema>;

// One flat object, not a union: a tool's parameters must be an object at the top, and models
// given a top-level union sent empty arguments.
// The corrections come before the reason: models write fields in order, and a reason written first
// was often sent alone, a fix with nothing in it that cost a turn (findings.md §3).
export const checkSchema = z.object({
  verdict: z.enum(["confirm", "fix"]),
  read: readPatchSchema
    .optional()
    .describe("For a fix: corrections to the reading, in this same call"),
  file: filePatchSchema
    .optional()
    .describe("For a fix: corrections to the filing, in this same call"),
  reason: z
    .string()
    .min(1)
    .optional()
    .describe(
      "For a fix: what was wrong, in one sentence, after the corrections"
    ),
});
export type CheckSubmission = z.infer<typeof checkSchema>;
