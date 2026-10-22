import { ORPCError } from "@orpc/server";
import {
  makeLive,
  rejectRevision,
  rollBack,
  saveRevision,
} from "@world-ledger/store/prompts/history";
import type { Decision } from "@world-ledger/store/prompts/history";
import { z } from "zod";

import { ownerProcedure } from "../index";
import {
  agentSchema,
  historySchema,
  loadHistory,
  loadRevisionText,
  revisionTextSchema,
} from "../views/prompts";

// The prompt history (DESIGN.md §14.4, LEARNING-PLAN.md §6.1): read it, save a draft, and move the
// live revision, each move with the owner's why. Nothing here deploys: production reads the live
// revision at each session's start.

const id = z.string().min(1).max(64);
const MAX_PART = 60_000;
const MIN_WHY = 3;
const why = z.string().trim().min(MIN_WHY).max(4000);

const decisionSchema = z.object({
  ok: z.boolean(),
  revision: z.string().nullable(),
  reason: z.string().nullable(),
  conflicts: z
    .array(z.object({ part: z.string(), reason: z.string() }))
    .nullable(),
});

const decided = (outcome: Decision) =>
  outcome.ok
    ? { ok: true, revision: outcome.revision, reason: null, conflicts: null }
    : {
        ok: false,
        revision: null,
        reason: outcome.reason,
        conflicts: outcome.conflicts ?? null,
      };

export const promptsRouter = {
  history: ownerProcedure
    .output(historySchema)
    .handler(({ context }) => loadHistory(context.db)),

  revision: ownerProcedure
    .input(z.object({ id }))
    .output(revisionTextSchema)
    .handler(async ({ context, input }) => {
      const revision = await loadRevisionText(context.db, input.id);
      if (!revision) {
        throw new ORPCError("NOT_FOUND");
      }
      return revision;
    }),

  saveDraft: ownerProcedure
    .input(
      z.object({
        agent: agentSchema,
        parentId: id.nullable(),
        parts: z.record(z.string(), z.string().max(MAX_PART)),
        title: z.string().trim().min(1).max(120),
        why,
      })
    )
    .output(z.object({ id: z.string(), n: z.number() }))
    .handler(async ({ context, input }) => {
      const { id: saved, n } = await saveRevision(context.db, {
        agent: input.agent,
        parentId: input.parentId,
        parts: input.parts,
        kind: "edit",
        status: "draft",
        title: input.title,
        why: input.why,
        author: context.session.user.id,
      });
      return { id: saved, n };
    }),

  makeLive: ownerProcedure
    .input(z.object({ id, why }))
    .output(decisionSchema)
    .handler(async ({ context, input }) =>
      decided(
        await makeLive(context.db, {
          id: input.id,
          by: context.session.user.id,
          why: input.why,
        })
      )
    ),

  rollBack: ownerProcedure
    .input(z.object({ to: id, why }))
    .output(decisionSchema)
    .handler(async ({ context, input }) =>
      decided(
        await rollBack(context.db, {
          to: input.to,
          by: context.session.user.id,
          why: input.why,
        })
      )
    ),

  reject: ownerProcedure
    .input(z.object({ id, why }))
    .output(decisionSchema)
    .handler(async ({ context, input }) =>
      decided(
        await rejectRevision(context.db, {
          id: input.id,
          by: context.session.user.id,
          why: input.why,
        })
      )
    ),
};
