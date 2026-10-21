import { setLiveProcessing } from "@world-ledger/db/settings";
import type { DecisionRequest } from "@world-ledger/store/audit/decide";
import { correctableKinds } from "@world-ledger/store/correct";
import type { CorrectionRequest } from "@world-ledger/store/correct";
import { z } from "zod";

import { ownerProcedure } from "../index";
import {
  consoleViewSchema,
  loadConsoleView,
  setSourcePaused,
} from "../views/console";

// The owner's console and record tools (UI milestone 7). Reads go straight to D1; a correction is
// a ledger write, so it goes to the pipeline's one Ledger writer, which pings open pages.

const id = z.string().min(1).max(64);
const MAX_REASON = 500;
const MAX_NAME = 200;
// At most this many documents for one "Read now", as the pipeline also holds.
const MAX_READ_NOW = 20;
const MAX_EDIT_AGAIN = 30;
const MIN_SAMPLE = 5;
const MAX_SAMPLE = 50;

// The pipeline's Audit Workflow parameters (apps/pipeline/src/rpc.ts AuditParams).
interface AuditParams {
  mode: "story" | "since" | "sample";
  storyId?: string;
  size?: number;
  requestedBy: string;
}

const receiptSchema = z.object({
  seq: z.number(),
  correction: z.string(),
  visibility: z.string(),
  replayed: z.boolean(),
});

const decisionReceiptSchema = z.object({
  seq: z.number(),
  replayed: z.boolean(),
});

export const consoleRouter = {
  view: ownerProcedure
    .output(consoleViewSchema)
    .handler(({ context }) => loadConsoleView(context.db)),

  // The switch for unattended spend. Turned on, readers start on documents captured from then on,
  // within the day's budget.
  setLive: ownerProcedure
    .input(z.object({ on: z.boolean() }))
    .handler(async ({ context, input }) => {
      await setLiveProcessing(context.db, input.on);
      return { on: input.on };
    }),

  // Read chosen documents now, while the switch is off: readers start at once, within the day's
  // budget, and the editors follow what they file for a few hours.
  readNow: ownerProcedure
    .input(z.object({ ids: z.array(id).min(1).max(MAX_READ_NOW) }))
    .output(z.object({ started: z.array(z.string()) }))
    .handler(async ({ context, input }) =>
      z.object({ started: z.array(z.string()) }).parse(
        await context.pipeline("/internal/read-now", {
          documentIds: input.ids,
        })
      )
    ),

  // Run stories' editors now: to try a new prompt, or after a correction, with the switch off.
  editAgain: ownerProcedure
    .input(z.object({ ids: z.array(id).min(1).max(MAX_EDIT_AGAIN) }))
    .output(
      z.object({ started: z.array(z.string()), waiting: z.array(z.string()) })
    )
    .handler(async ({ context, input }) =>
      z
        .object({ started: z.array(z.string()), waiting: z.array(z.string()) })
        .parse(
          await context.pipeline("/internal/edit-again", {
            storyIds: input.ids,
          })
        )
    ),

  pauseSource: ownerProcedure
    .input(z.object({ id, paused: z.boolean() }))
    .handler(async ({ context, input }) => {
      await setSourcePaused(context.db, input.id, input.paused);
      return input;
    }),

  // Hide, delete or undo the latest correction of a record, or rename a topic.
  correct: ownerProcedure
    .input(
      z.object({
        kind: z.enum(correctableKinds),
        id,
        action: z.enum(["hide", "delete", "undo", "rename"]),
        reason: z.string().max(MAX_REASON).nullable().default(null),
        // A rename's new name; the Ledger writer checks its length and that no topic has it.
        name: z.string().max(MAX_NAME).optional(),
      })
    )
    .output(receiptSchema)
    .handler(async ({ context, input }) => {
      const request: CorrectionRequest = {
        key: crypto.randomUUID(),
        author: context.session.user.id,
        subject: { kind: input.kind, id: input.id },
        action: input.action,
        reason: input.reason,
        ...(input.name === undefined ? {} : { name: input.name }),
      };
      return receiptSchema.parse(
        await context.pipeline("/internal/correct", request)
      );
    }),

  // Approve or reject an auditor's proposal. Approved, a hide can be undone; a merge or a move
  // cannot, which the console says before the owner approves.
  decide: ownerProcedure
    .input(z.object({ id, decision: z.enum(["approve", "reject"]) }))
    .output(decisionReceiptSchema)
    .handler(async ({ context, input }) => {
      const request: DecisionRequest = {
        key: crypto.randomUUID(),
        author: context.session.user.id,
        correctionId: input.id,
        decision: input.decision,
      };
      return decisionReceiptSchema.parse(
        await context.pipeline("/internal/decide", request)
      );
    }),

  // Start an audit on tier 1: one story, every story edited since the last "since" audit, or a
  // blind sample of a story's judged claims. Applied fixes and proposals come back as corrections.
  audit: ownerProcedure
    .input(
      z.discriminatedUnion("mode", [
        z.object({ mode: z.literal("story"), storyId: id }),
        z.object({ mode: z.literal("since") }),
        z.object({
          mode: z.literal("sample"),
          size: z.number().int().min(MIN_SAMPLE).max(MAX_SAMPLE).optional(),
        }),
      ])
    )
    .output(z.object({ id: z.string() }))
    .handler(async ({ context, input }) => {
      const params: AuditParams = {
        ...input,
        requestedBy: context.session.user.id,
      };
      return z
        .object({ id: z.string() })
        .parse(await context.pipeline("/internal/audit", params));
    }),
};
