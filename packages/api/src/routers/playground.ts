import { ORPCError } from "@orpc/server";
import {
  MAX_COLUMNS,
  columnConfigSchema,
} from "@world-ledger/store/playground/config";
import { z } from "zod";

import { ownerProcedure } from "../index";
import { pageSchema } from "../views/console-tables";
import {
  findSubjects,
  loadOutputs,
  loadPrompts,
  loadRun,
  loadRuns,
  loadTranscript,
  outputsSchema,
  runPageSchema,
  runSchema,
  savePrompt,
  savePromptSchema,
  transcriptSchema,
} from "../views/playground";

// The console's Playground tab (DESIGN.md §14): runs read from the playground's index, transcripts
// and outputs from R2, and a run started in the pipeline, which records it and runs its Workflows.

const id = z.string().min(1).max(64);

const startedSchema = z.union([
  z.object({ runId: z.string(), columns: z.array(z.string()) }),
  z.object({ refused: z.string() }),
]);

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

  prompts: ownerProcedure.handler(({ context }) => loadPrompts(context.db)),

  savePrompt: ownerProcedure
    .input(savePromptSchema)
    .output(z.object({ id: z.string() }))
    .handler(({ context, input }) =>
      savePrompt(context.db, context.session.user.id, input)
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
