import { addTopUp, setLiveProcessing } from "@world-ledger/db/settings";
import type { DecisionRequest } from "@world-ledger/store/audit/decide";
import { correctableKinds } from "@world-ledger/store/correct";
import type { CorrectionRequest } from "@world-ledger/store/correct";
import { z } from "zod";

import { ownerProcedure } from "../index";
import { loadQuality, qualitySchema, setSourcePaused } from "../views/console";
import {
  anthropicBalanceSchema,
  consoleOverviewSchema,
  consoleStatusSchema,
  loadConsoleOverview,
  loadConsoleStatus,
} from "../views/console-status";
import {
  loadReadQueue,
  loadSessionRows,
  loadSourceTable,
  pageSchema,
  queueFilterSchema,
  queuePageSchema,
  sessionFilterSchema,
  sessionPageSchema,
  sourceTableRowSchema,
} from "../views/console-tables";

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

// What the pipeline holds for the header: the daily cap and the model provider's credit.
const pipelineStatusSchema = z.object({
  cap: z.number(),
  credit: z
    .object({ total: z.number(), used: z.number(), left: z.number() })
    .nullable(),
  anthropic: anthropicBalanceSchema,
});

// The largest single top-up the console takes; a typo of an extra zero is caught by asking again.
const MAX_TOP_UP = 10_000;

export const consoleRouter = {
  // The header, every half minute: the switch, budget, credit, capture and what waits.
  status: ownerProcedure
    .output(consoleStatusSchema)
    .handler(async ({ context }) => {
      // The header still draws when the pipeline does not answer; the cap and credit show as unknown.
      const pipeline = await context
        .pipeline("/internal/status")
        .then((body) => pipelineStatusSchema.parse(body))
        .catch(() => null);
      return loadConsoleStatus(context.db, pipeline);
    }),

  overview: ownerProcedure
    .output(consoleOverviewSchema)
    .handler(({ context }) => loadConsoleOverview(context.db)),

  // Documents waiting for a reader, a page at a time, filtered by source, bloc and title.
  queue: ownerProcedure
    .input(queueFilterSchema)
    .output(queuePageSchema)
    .handler(({ context, input }) => loadReadQueue(context.db, input)),

  sources: ownerProcedure
    .output(z.array(sourceTableRowSchema))
    .handler(({ context }) => loadSourceTable(context.db)),

  // Agent sessions, a page at a time, filtered by agent and status.
  activity: ownerProcedure
    .input(sessionFilterSchema)
    .output(sessionPageSchema)
    .handler(({ context, input }) => loadSessionRows(context.db, input)),

  quality: ownerProcedure
    .input(
      z.object({
        markers: pageSchema.default({ page: 0, size: 50 }),
        corrections: pageSchema.default({ page: 0, size: 50 }),
      })
    )
    .output(qualitySchema)
    .handler(({ context, input }) => loadQuality(context.db, input)),

  // What the owner bought at Anthropic, which has no API for the balance (PLAYGROUND-PLAN.md §7).
  addTopUp: ownerProcedure
    .input(
      z.object({
        amountUsd: z.number().positive().max(MAX_TOP_UP),
        at: z.number().int().positive().optional(),
      })
    )
    .handler(async ({ context, input }) => {
      await addTopUp(context.db, {
        amountUsd: input.amountUsd,
        at: input.at ?? Date.now(),
      });
      return { ok: true };
    }),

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
