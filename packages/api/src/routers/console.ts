import { setLiveProcessing } from "@world-ledger/db/settings";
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

  pauseSource: ownerProcedure
    .input(z.object({ id, paused: z.boolean() }))
    .handler(async ({ context, input }) => {
      await setSourcePaused(context.db, input.id, input.paused);
      return input;
    }),

  // Hide, delete or undo the latest correction of a record.
  correct: ownerProcedure
    .input(
      z.object({
        kind: z.enum(correctableKinds),
        id,
        action: z.enum(["hide", "delete", "undo"]),
        reason: z.string().max(MAX_REASON).nullable().default(null),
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
      };
      return receiptSchema.parse(
        await context.pipeline("/internal/correct", request)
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
