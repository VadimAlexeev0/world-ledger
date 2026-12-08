import type { CheckedProfile } from "@world-ledger/domain/contracts/check-profile";
import type { ResolvedUpkeep } from "@world-ledger/domain/contracts/check-upkeep";
import {
  entityCheckSchema,
  profileSchema,
  upkeepSchema,
} from "@world-ledger/domain/contracts/entity-editor";
import { z } from "zod";

import type { AgentSpec } from "../harness/session";
import { readTool, submitTool } from "../harness/tools";
import { ownerNotesBlock } from "../learning/owner-notes";
import { precedentsBlock } from "../learning/precedents";
import type { PrecedentCase } from "../learning/precedents";
import { lookUp } from "../reader/memory";
import { renderWikidataHits } from "../wikidata/search";
import {
  checkProfilePhase,
  checkReviewPhase,
  checkUpkeepPhase,
  keepUnrevised,
  readGivenItem,
  setUpkeepAside,
} from "./checks";
import { claimsOf, dossierOf, factsOf, noteDossier, noteQids } from "./memory";
import type { EntityEditorContext } from "./ports";
import { ENTITY_EDITOR_PROMPTS } from "./prompt";
import type { EntityEditorPrompts } from "./prompt";
import { renderOpening, renderProfilePhase, renderReview } from "./render";

// The entity editor (ARCHITECTURE.md §6, AGENT-LOOP-PLAN.md §6.3): upkeep of relations and identity,
// a profile, and the self-check. Read tools are offered throughout and take lists. The check phase
// starts fresh from the opening, with the profile and upkeep laid out beside their evidence.

export type { EntityEditorResult } from "./checks";

const MAX_TURNS = 12;
const MAX_REJECTIONS = 3;
const MAX_LOOKUPS = 10;

const queries = z.object({
  queries: z.array(z.string().min(1)).min(1).max(MAX_LOOKUPS),
});
const records = z.object({
  ids: z.array(z.string().min(1)).min(1).max(MAX_LOOKUPS),
});

const readTools = [
  readTool({
    name: "read_record",
    description:
      "Read ledger events (ev_…) with all their claims, stories (st_…) with their events, or entities (ent_…) with their names and recent events. Give every ID you need at once.",
    schema: records,
    run: (input, ctx: EntityEditorContext, memory) =>
      lookUp(memory, input.ids, (id) => ctx.ports.readRecord(id)),
  }),
  readTool({
    name: "search_ledger",
    description:
      "Search the ledger's entities, stories, events and claims by one to three words per query. Give every query you need at once.",
    schema: queries,
    run: (input, ctx: EntityEditorContext, memory) =>
      lookUp(memory, input.queries, (q) => ctx.ports.searchLedger(q)),
  }),
  readTool({
    name: "search_wikidata",
    description:
      "Search Wikidata by name, for the entity's Wikidata ID when no match shown fits. Give every name you need at once.",
    schema: queries,
    run: async (input, ctx: EntityEditorContext, memory) => {
      const answers = await Promise.all(
        [...new Set(input.queries)].map(async (q) => {
          const hits = await ctx.ports.searchWikidata(q).catch(() => []);
          noteQids(
            memory,
            hits.map((h) => h.qid)
          );
          return `## ${q}\n${renderWikidataHits(hits)}`;
        })
      );
      return answers.join("\n\n");
    },
  }),
];

export interface EntityEditorSpecOptions {
  // Prompt parts in place of the shipped ones, for trials and the playground.
  prompts?: Partial<EntityEditorPrompts>;
  // The owner's notes for this run, from "Redo with my note".
  notes?: readonly string[];
  // The owner's past corrections of the editor's work, nearest first.
  precedents?: readonly PrecedentCase[];
}

export const makeEntityEditorSpec = ({
  prompts: replaced = {},
  notes = [],
  precedents = [],
}: EntityEditorSpecOptions = {}): AgentSpec<EntityEditorContext> => {
  const prompts = { ...ENTITY_EDITOR_PROMPTS, ...replaced };
  return {
    agent: "entity_editor",
    system: prompts.system,
    opening: async (ctx, memory) => {
      const dossier = await ctx.ports.dossier(ctx.entityId);
      if (!dossier) {
        throw new Error(`entity ${ctx.entityId} is no longer in the ledger`);
      }
      noteDossier(memory, dossier);
      return `${renderOpening(dossier)}${precedentsBlock(precedents)}${ownerNotesBlock(notes)}`;
    },
    maxTurns: MAX_TURNS,
    maxRejections: MAX_REJECTIONS,
    phases: [
      {
        name: "upkeep",
        tier: "work",
        enter: () => Promise.resolve(prompts.upkeep),
        read: readTools,
        giveUp: setUpkeepAside,
        submit: submitTool({
          name: "submit_upkeep",
          description:
            "Submit the changes to the entity's relations and identity; an empty submission when nothing needs doing.",
          schema: upkeepSchema,
          check: (input, ctx: EntityEditorContext, _results, memory) =>
            checkUpkeepPhase(input, ctx, memory),
        }),
      },
      {
        name: "profile",
        tier: "work",
        enter: async (ctx, results, memory) => {
          const upkeep = results.upkeep as ResolvedUpkeep;
          const item = await readGivenItem(ctx, memory, upkeep.qid);
          return renderProfilePhase(
            upkeep,
            dossierOf(memory),
            claimsOf(memory),
            factsOf(memory, null),
            item,
            prompts.profile
          );
        },
        read: readTools,
        submit: submitTool({
          name: "submit_profile",
          description: "Submit the profile and, if needed, a new description.",
          schema: profileSchema,
          check: (input, ctx: EntityEditorContext, results, memory) =>
            checkProfilePhase(input, ctx, results, memory),
        }),
      },
      {
        name: "check",
        tier: "work",
        fresh: true,
        enter: (_ctx, results, memory) => {
          const upkeep = results.upkeep as ResolvedUpkeep;
          return Promise.resolve(
            renderReview(
              results.profile as CheckedProfile,
              upkeep,
              dossierOf(memory),
              claimsOf(memory),
              factsOf(memory, upkeep.qid),
              prompts.reviewQuestions
            )
          );
        },
        read: readTools,
        giveUp: keepUnrevised,
        submit: submitTool({
          name: "submit_check",
          description:
            'Confirm the profile and upkeep, or send verdict "fix" with the reason and the whole corrected profile, upkeep or both.',
          schema: entityCheckSchema,
          check: (input, ctx: EntityEditorContext, results, memory) =>
            checkReviewPhase(input, ctx, results, memory),
        }),
      },
    ],
  };
};

export const entityEditorSpec = makeEntityEditorSpec();
