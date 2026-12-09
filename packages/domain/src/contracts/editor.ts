import { z } from "zod";

import {
  contestationValues,
  corroborationValues,
  gradeValues,
  incentiveValues,
  proximityValues,
} from "../trust";
import {
  claimRelationKinds,
  storyLinkTypes,
  storyStatuses,
  storyTemplates,
} from "../vocabulary";

// What the story editor submits (architecture.md §6): the judge phase's judgements, relinks and
// young merges; the write phase's edition; the self-check's confirmation or fixes. The model refers
// to records by the keys code gave them (cl12, ev3, en4); code maps them to ledger IDs.

const keyOf = (prefix: string) =>
  z.string().regex(new RegExp(`^${prefix}\\d+$`, "u"), `a key like ${prefix}1`);

export const claimRef = keyOf("cl");
export const eventRef = keyOf("ev");
export const assertionRef = keyOf("as");
export const entityRef = keyOf("en");
export const relationRef = keyOf("rel");
export const storyRef = keyOf("st");

// Judge -----------------------------------------------------------------------------------------

export const incentiveSchema = z.object({
  party: z.string().min(1).describe("A party the claim concerns"),
  gains: z
    .string()
    .min(1)
    .describe(
      "What it gains or loses if the claim is believed, one short clause"
    ),
  alignment: z.enum(incentiveValues),
});

export const claimJudgementSchema = z.object({
  claim: claimRef,
  why: z
    .string()
    .nullish()
    .describe(
      "At most 25 words on what is not obvious from the evidence, before you judge"
    ),
  self_attested: z.boolean(),
  independent_corroboration: z.enum(corroborationValues),
  evidence_proximity: z.enum(proximityValues),
  incentive_alignment: z.enum(incentiveValues),
  contestation: z.enum(contestationValues),
  specificity: z.enum(gradeValues),
  plausibility: z.enum(gradeValues),
  contradicted_against_interest: z.boolean(),
  enemy_losses: z.boolean(),
  incentives: z.array(incentiveSchema).nullish(),
});
export type ClaimJudgement = z.infer<typeof claimJudgementSchema>;

export const relinkKinds = ["same_as", ...claimRelationKinds] as const;
export type RelinkKind = (typeof relinkKinds)[number];

export const relinkSchema = z.object({
  claim: claimRef,
  other: claimRef,
  kind: z.enum(relinkKinds),
  why: z.string().min(1).describe("One short sentence"),
});
export type Relink = z.infer<typeof relinkSchema>;

export const mergeSchema = z.object({
  kind: z.enum(["event", "story"]),
  from: z.string().describe("The duplicate marked new: an ev… or st… key"),
  into: z.string().describe("The record it duplicates: an ev… key, or st1"),
  why: z.string().min(1).describe("One short sentence"),
});
export type Merge = z.infer<typeof mergeSchema>;

export const moveSchema = z.object({
  claim: claimRef,
  event: eventRef.describe("The event of this story it belongs to"),
  why: z.string().min(1).describe("One short sentence"),
});
export type Move = z.infer<typeof moveSchema>;

// An event of this story that belongs to another situation, moved to a related story or to a new
// one (owner, 9 Dec 2026: the US–Iran lead held the detained sailors row and the pullout threats).
export const regroupSchema = z.object({
  event: eventRef.describe("An event of this story, st1"),
  story: z
    .string()
    .describe('The related story it belongs to (an st… key), or "new"'),
  title: z
    .string()
    .nullish()
    .describe(
      "A new story's working title, as a news headline; null otherwise"
    ),
  why: z.string().min(1).describe("One short sentence"),
});
export type Regroup = z.infer<typeof regroupSchema>;

export const judgePartSchema = z.object({
  // The first part carries duplicates only, and the model is told to leave out what is empty:
  // an omitted list is an empty one (findings.md §10, the first night live).
  judgements: z.array(claimJudgementSchema).default([]),
  relinks: z.array(relinkSchema).nullish(),
  merges: z.array(mergeSchema).nullish(),
  moves: z.array(moveSchema).nullish(),
  regroups: z.array(regroupSchema).nullish(),
  done: z.boolean().nullish().describe("True on the last part"),
});
export type JudgePart = z.infer<typeof judgePartSchema>;

// Write -----------------------------------------------------------------------------------------

export const tileSizes = ["S", "M", "L", "W", "XL"] as const;

export const linkSchema = z.object({
  text: z
    .string()
    .min(1)
    .describe(
      "The words in the sentence that name it, exactly as written there"
    ),
  ref: z.string().describe("Its key: en…, ev… or st…"),
});
export type Link = z.infer<typeof linkSchema>;

export const proseSchema = z.object({
  text: z.string().min(1).describe("One sentence of plain text"),
  cites: z
    .array(claimRef)
    .min(1)
    .describe("The claims it rests on, and no others"),
  links: z
    .array(linkSchema)
    .nullish()
    .describe("Names to link: each on its first mention in this section"),
});
export type Prose = z.infer<typeof proseSchema>;

const caption = z.string().min(1).describe("2–5 words, at most 30 characters");
const size = z.enum(tileSizes).nullish();

export const draftBlockSchema = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("key_figures"),
    caption,
    items: z
      .array(
        z.object({
          claim: claimRef,
          label: z
            .string()
            .min(1)
            .describe("What the figure measures, at most 40 characters"),
        })
      )
      .min(1),
  }),
  z.object({
    kind: z.literal("figures_over_time"),
    caption,
    size,
    measure: z.string().min(1),
    series: z
      .array(
        z.object({
          name: z.string().min(1),
          party: entityRef.nullish(),
          claims: z.array(claimRef).min(1),
        })
      )
      .min(1),
  }),
  z.object({
    kind: z.literal("timeline"),
    caption,
    size,
    events: z.array(eventRef).min(1),
  }),
  z.object({
    kind: z.literal("whats_next"),
    caption,
    size,
    items: z
      .array(
        z.object({
          at: z
            .string()
            .describe("ISO date: 2026-10-27, or 2026-11 for a month"),
          precision: z.enum(["day", "week", "month"]),
          label: z.string().min(1).describe("At most 50 characters"),
          cites: z.array(claimRef).min(1),
        })
      )
      .min(1),
  }),
  z.object({
    kind: z.literal("rival_accounts"),
    caption,
    size,
    disputes: z
      .array(
        z.object({
          question: z.string().min(1).describe("At most 60 characters"),
          accounts: z
            .array(
              z.object({
                claim: claimRef,
                party: z.string().min(1).describe("Who gives this account"),
              })
            )
            .min(2),
        })
      )
      .min(1),
  }),
  z.object({
    kind: z.literal("quotes"),
    caption,
    size,
    assertions: z.array(assertionRef).min(1),
  }),
  z.object({
    kind: z.literal("map"),
    caption,
    size,
    places: z
      .array(
        z.object({
          entity: entityRef,
          label: z.string().min(1),
          events: z.array(eventRef),
        })
      )
      .min(1),
  }),
  z.object({
    kind: z.literal("actors"),
    caption,
    size,
    entities: z.array(entityRef).min(2),
    relations: z.array(relationRef).nullish(),
  }),
  z.object({
    kind: z.literal("facts"),
    title: z
      .string()
      .min(1)
      .describe("The section's label, at most 30 characters"),
    sentences: z.array(proseSchema).min(1),
  }),
  z.object({
    kind: z.literal("analysis"),
    sentences: z.array(proseSchema).min(1),
  }),
  z.object({ kind: z.literal("sources") }),
]);
export type DraftBlock = z.infer<typeof draftBlockSchema>;

export const headlineSchema = z.object({
  event: eventRef,
  headline: z.string().min(1).describe("About 8 words, at most 60 characters"),
});

export const writeSchema = z.object({
  title: z.string().min(1).describe("About 10 words, at most 70 characters"),
  standfirst: z.array(proseSchema).min(1),
  template: z.enum(storyTemplates),
  status: z.enum(storyStatuses),
  significance: z.number().int().min(1).max(5),
  blocks: z.array(draftBlockSchema).min(1),
  headlines: z.array(headlineSchema).nullish(),
  topics: z
    .array(
      z.object({
        topic: z
          .string()
          .nullish()
          .describe("A topic's key (tp…), for one the ledger has"),
        name: z
          .string()
          .nullish()
          .describe("A new topic's name, when none fits"),
        rename: z
          .string()
          .nullish()
          .describe(
            "A new name for the ledger topic chosen, when its name breaks the house style"
          ),
        rename_why: z
          .string()
          .nullish()
          .describe("Why it is renamed, in at most 12 words"),
      })
    )
    .min(1),
  story_links: z
    .array(
      z.object({
        story: storyRef,
        type: z.enum(storyLinkTypes),
        why: z.string().min(1),
      })
    )
    .nullish(),
  topic_summaries: z
    .array(
      z.object({
        topic: z.string().describe("The topic's key, or a new topic's name"),
        sentences: z.array(proseSchema).min(1),
      })
    )
    .nullish(),
  markers: z
    .array(
      z.object({
        subject: z.string().describe("The key of the record it concerns"),
        reason: z.string().min(1),
        priority: z.number().int().min(1).max(3),
      })
    )
    .nullish(),
});
export type WriteSubmission = z.infer<typeof writeSchema>;

// Self-check ------------------------------------------------------------------------------------

export const reviewSchema = z.object({
  verdict: z.enum(["confirm", "fix"]),
  fixes: z
    .array(
      z.object({
        sentence: z.string().regex(/^p\d+$/u, "a sentence number like p3"),
        sentences: z
          .array(proseSchema)
          .describe(
            "What replaces it: one sentence, two when splitting it, none to drop it"
          ),
        reason: z
          .string()
          .min(1)
          .describe("At most 12 words: what was wrong with it"),
      })
    )
    .nullish(),
  title: z.string().nullish().describe("A corrected title, if it needs one"),
  headlines: z.array(headlineSchema).nullish(),
});
export type ReviewSubmission = z.infer<typeof reviewSchema>;
