import { ORPCError } from "@orpc/server";
import { withCase } from "@world-ledger/store/cases/record";
import { foldCases } from "@world-ledger/store/learning/teacher";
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
import { whySchema } from "../why";

// The prompt history (DESIGN.md §14.4, LEARNING-PLAN.md §6.1): read it, save a draft, and move the
// live revision, each move with the owner's why. Nothing here deploys: production reads the live
// revision at each session's start.

const id = z.string().min(1).max(64);
const MAX_PART = 60_000;

const decisionSchema = z.object({
  ok: z.boolean(),
  revision: z.string().nullable(),
  reason: z.string().nullable(),
  conflicts: z
    .array(z.object({ part: z.string(), reason: z.string() }))
    .nullable(),
});

/** A decision that went through; one that did not is an error, so the Why sheet stays open. */
const decided = (outcome: Decision) => {
  if (!outcome.ok) {
    throw new ORPCError("CONFLICT", {
      message: outcome.conflicts?.length
        ? `${outcome.reason}: ${outcome.conflicts.map((c) => `${c.part}, ${c.reason}`).join("; ")}`
        : outcome.reason,
    });
  }
  return {
    ok: true,
    revision: outcome.revision,
    reason: null,
    conflicts: null,
  };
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
        why: whySchema,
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
        why: input.why.reason,
        author: context.session.user.id,
      });
      // The draft is the action's subject, so its case is written once the draft exists.
      await withCase(
        context.db,
        {
          action: "prompt_draft",
          subject: { kind: "prompt_revision", id: saved },
          why: input.why,
          author: context.session.user.id,
        },
        () => Promise.resolve({ id: saved, n })
      );
      return { id: saved, n };
    }),

  makeLive: ownerProcedure
    .input(z.object({ id, why: whySchema }))
    .output(decisionSchema)
    .handler(({ context, input }) =>
      withCase(
        context.db,
        {
          action: "prompt_live",
          subject: { kind: "prompt_revision", id: input.id },
          why: input.why,
          author: context.session.user.id,
        },
        async () => {
          const outcome = decided(
            await makeLive(context.db, {
              id: input.id,
              by: context.session.user.id,
              why: input.why.reason,
            })
          );
          // A lesson's cases now point at the revision they went into.
          await foldCases(context.db, input.id);
          return outcome;
        }
      )
    ),

  rollBack: ownerProcedure
    .input(z.object({ to: id, why: whySchema }))
    .output(decisionSchema)
    .handler(({ context, input }) =>
      withCase(
        context.db,
        {
          action: "prompt_rollback",
          subject: { kind: "prompt_revision", id: input.to },
          why: input.why,
          author: context.session.user.id,
        },
        async () =>
          decided(
            await rollBack(context.db, {
              to: input.to,
              by: context.session.user.id,
              why: input.why.reason,
            })
          )
      )
    ),

  reject: ownerProcedure
    .input(z.object({ id, why: whySchema }))
    .output(decisionSchema)
    .handler(({ context, input }) =>
      withCase(
        context.db,
        {
          action: "prompt_reject",
          subject: { kind: "prompt_revision", id: input.id },
          why: input.why,
          author: context.session.user.id,
        },
        async () =>
          decided(
            await rejectRevision(context.db, {
              id: input.id,
              by: context.session.user.id,
              why: input.why.reason,
            })
          )
      )
    ),
};
