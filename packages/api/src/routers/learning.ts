import { ORPCError } from "@orpc/server";
import { withCase } from "@world-ledger/store/cases/record";
import { z } from "zod";

import { ownerProcedure } from "../index";
import {
  caseDetailSchema,
  casePageSchema,
  casesFilterSchema,
  learningSchema,
  loadCaseDetail,
  loadCases,
  loadLearning,
  loadSessionTranscript,
} from "../views/learning";
import { transcriptSchema } from "../views/playground";
import { whySchema } from "../why";

// The Learning tab (DESIGN.md §15.2): what the owner's cases taught, the cases themselves, the
// sessions behind them, and the teacher, which the owner can run with a why.

const id = z.string().min(1).max(64);

export const learningRouter = {
  overview: ownerProcedure
    .output(learningSchema)
    .handler(({ context }) => loadLearning(context.db)),

  cases: ownerProcedure
    .input(casesFilterSchema)
    .output(casePageSchema)
    .handler(({ context, input }) => loadCases(context.db, input)),

  case: ownerProcedure
    .input(z.object({ id }))
    .output(caseDetailSchema)
    .handler(async ({ context, input }) => {
      const detail = await loadCaseDetail(context.db, input.id);
      if (!detail) {
        throw new ORPCError("NOT_FOUND");
      }
      return detail;
    }),

  transcript: ownerProcedure
    .input(z.object({ sessionId: id }))
    .output(transcriptSchema.nullable())
    .handler(({ context, input }) =>
      loadSessionTranscript(context.db, context.readObject, input.sessionId)
    ),

  // The teacher now, on the cases no teacher has read; one run at a time.
  teach: ownerProcedure
    .input(z.object({ why: whySchema }))
    .output(z.object({ runId: z.string() }))
    .handler(({ context, input }) =>
      withCase(
        context.db,
        {
          action: "teach",
          subject: { kind: "teacher", id: "teacher" },
          why: input.why,
          author: context.session.user.id,
        },
        async () =>
          z.object({ runId: z.string() }).parse(
            await context.pipeline("/internal/learning/teach", {
              startedBy: context.session.user.id,
              reason: input.why.reason,
            })
          )
      )
    ),
};
