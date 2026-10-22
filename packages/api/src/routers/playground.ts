import { ORPCError } from "@orpc/server";
import { MAX_ADVISOR_ROUNDS } from "@world-ledger/store/playground/advisor";
import {
  MAX_COLUMNS,
  columnConfigSchema,
} from "@world-ledger/store/playground/config";
import { z } from "zod";

import { ownerProcedure } from "../index";
import {
  advisorSchema,
  loadAdvisorTranscript,
  loadAdvisors,
} from "../views/advisor";
import { pageSchema } from "../views/console-tables";
import {
  findSubjects,
  loadOutputs,
  loadRun,
  loadRuns,
  loadTranscript,
  outputsSchema,
  runPageSchema,
  runSchema,
  transcriptSchema,
} from "../views/playground";

// The console's Playground tab (DESIGN.md §14): runs read from the playground's index, transcripts
// and outputs from R2, and a run started in the pipeline, which records it and runs its Workflows.

const id = z.string().min(1).max(64);

const advisedSchema = z.union([
  z.object({ advisorId: z.string() }),
  z.object({ refused: z.string() }),
]);

const startedSchema = z.union([
  z.object({ runId: z.string(), columns: z.array(z.string()) }),
  z.object({ refused: z.string() }),
]);

const MAX_REPLAY_CASES = 6;
const MAX_CONTROLS = 3;

const replayedSchema = z.object({
  runs: z.array(
    z.object({
      runId: z.string(),
      caseId: z.string().nullable(),
      subject: z.object({ kind: z.string(), id: z.string() }),
    })
  ),
  skipped: z.array(z.string()),
});

export const playgroundRouter = {
  runs: ownerProcedure
    .input(pageSchema)
    .output(runPageSchema)
    .handler(({ context, input }) => loadRuns(context.db, input)),

  run: ownerProcedure
    .input(z.object({ id }))
    .output(runSchema)
    .handler(async ({ context, input }) => {
      const run = await loadRun(context.db, input.id);
      if (!run) {
        throw new ORPCError("NOT_FOUND");
      }
      return run;
    }),

  // A column's outputs: the filing and each edition it wrote.
  outputs: ownerProcedure
    .input(z.object({ columnId: id }))
    .output(outputsSchema.nullable())
    .handler(({ context, input }) =>
      loadOutputs(context.db, context.readObject, input.columnId)
    ),

  // A session's transcript: its turns and every message.
  transcript: ownerProcedure
    .input(z.object({ sessionId: id }))
    .output(transcriptSchema.nullable())
    .handler(({ context, input }) =>
      loadTranscript(context.db, context.readObject, input.sessionId)
    ),

  start: ownerProcedure
    .input(
      z.object({
        subject: z.object({
          kind: z.enum(["document", "story", "entity"]),
          id,
        }),
        columns: z.array(columnConfigSchema).min(1).max(MAX_COLUMNS),
        note: z.string().max(500).nullable(),
      })
    )
    .output(startedSchema)
    .handler(async ({ context, input }) =>
      startedSchema.parse(
        await context.pipeline("/internal/playground/start", {
          ...input,
          startedBy: "owner",
        })
      )
    ),

  // The advisor (PLAYGROUND-PLAN.md §3.4): started from a finished column, run in the pipeline.
  advisors: ownerProcedure
    .input(z.object({ runId: id }))
    .output(z.array(advisorSchema))
    .handler(({ context, input }) => loadAdvisors(context.db, input.runId)),

  advise: ownerProcedure
    .input(
      z.object({
        baseColumnId: id,
        agent: z.enum(["reader", "storyEditor", "entityEditor"]),
        goal: z.string().trim().min(1).max(2000),
        maxRounds: z.number().int().min(1).max(MAX_ADVISOR_ROUNDS),
      })
    )
    .output(advisedSchema)
    .handler(async ({ context, input }) =>
      advisedSchema.parse(
        await context.pipeline("/internal/playground/advise", {
          ...input,
          startedBy: "owner",
        })
      )
    ),

  // A candidate revision replayed beside the live one on cases and a control set (LEARNING-PLAN.md
  // §7): a run per subject, each with the live and the candidate column.
  replay: ownerProcedure
    .input(
      z.object({
        agent: z.enum(["reader", "storyEditor", "entityEditor"]),
        revision: id,
        caseIds: z.array(id).max(MAX_REPLAY_CASES),
        controls: z.number().int().min(0).max(MAX_CONTROLS).default(2),
      })
    )
    .output(replayedSchema)
    .handler(async ({ context, input }) =>
      replayedSchema.parse(
        await context.pipeline("/internal/playground/replay", {
          ...input,
          startedBy: context.session.user.id,
        })
      )
    ),

  stopAdvisor: ownerProcedure
    .input(z.object({ advisorId: id }))
    .output(z.object({ ok: z.literal(true) }))
    .handler(async ({ context, input }) => {
      await context.pipeline("/internal/playground/advisor-stop", input);
      return { ok: true as const };
    }),

  advisorTranscript: ownerProcedure
    .input(z.object({ advisorId: id, sessionId: id }))
    .output(transcriptSchema.nullable())
    .handler(({ context, input }) =>
      loadAdvisorTranscript(
        context.db,
        context.readObject,
        input.advisorId,
        input.sessionId
      )
    ),

  // Stories or entities by name, for a run's subject; documents come from the Read now queue.
  subjects: ownerProcedure
    .input(
      z.object({
        kind: z.enum(["story", "entity"]),
        q: z.string().min(1).max(200),
      })
    )
    .output(z.array(z.object({ id: z.string(), name: z.string() })))
    .handler(({ context, input }) =>
      findSubjects(context.db, input.kind, input.q)
    ),
};
