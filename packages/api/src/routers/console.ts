import { ORPCError } from "@orpc/server";
import type { CaseAction } from "@world-ledger/db/schema/cases";
import {
  addTopUp,
  modelChoices,
  saveModelChoices,
  setLiveProcessing,
} from "@world-ledger/db/settings";
import { relinkKinds } from "@world-ledger/domain/contracts/editor";
import { entityTypes, trustLabels } from "@world-ledger/domain/vocabulary";
import type { DecisionRequest } from "@world-ledger/store/audit/decide";
import type {
  OwnerFix,
  OwnerFixRequest,
} from "@world-ledger/store/audit/owner-fix";
import { withCase, withCases } from "@world-ledger/store/cases/record";
import { correctableKinds } from "@world-ledger/store/correct";
import type { CorrectionRequest } from "@world-ledger/store/correct";
import { openFlag, settleFlag } from "@world-ledger/store/flags";
import { z } from "zod";

import { ownerProcedure } from "../index";
import { loadQuality, qualitySchema, setSourcePaused } from "../views/console";
import {
  anthropicBalanceSchema,
  consoleOverviewSchema,
  consoleStatusSchema,
  loadConsoleOverview,
  loadConsoleStatus,
  planMetersSchema,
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
  pipelineSourcesSchema,
  sourceTableRowSchema,
} from "../views/console-tables";
import { ledgersPageSchema } from "../views/ledgers";
import {
  loadModelsPage,
  modelsPageSchema,
  pipelineModelsSchema,
} from "../views/models";
import { whySchema } from "../why";

// The owner's console and record tools (UI milestone 7). Reads go straight to D1; a correction is
// a ledger write, so it goes to the pipeline's one Ledger writer, which pings open pages.

const id = z.string().min(1).max(64);
const MAX_NAME = 200;
// At most this many documents for one "Read now", as the pipeline also holds.
const MAX_READ_NOW = 20;
const MAX_EDIT_AGAIN = 30;
// Every source in the registry can be paused or resumed in one go.
const MAX_BULK_SOURCES = 200;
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
  commandCode: planMetersSchema.nullable().default(null),
});

// The largest single top-up the console takes; a typo of an extra zero is caught by asking again.
const MAX_TOP_UP = 10_000;

const sentencePlaceSchema = z.object({
  list: z.enum(["standfirst", "block"]),
  block: z.number().int().min(0),
  index: z.number().int().min(0),
});

const MAX_SENTENCE = 600;
const MAX_LABEL = 200;

const ownerFixSchema = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("merge"),
    record: z.enum(["claim", "event", "story", "entity"]),
    fromId: id,
    intoId: id,
  }),
  z.object({ kind: z.literal("move"), claimId: id, eventId: id }),
  z.object({
    kind: z.literal("relink"),
    claimId: id,
    otherId: id,
    relation: z.enum(relinkKinds),
  }),
  z.object({
    kind: z.literal("retype"),
    entityId: id,
    after: z.enum(entityTypes),
  }),
  // The Ledger writer checks the line's length; a full stop at its end is dropped.
  z.object({
    kind: z.literal("describe"),
    entityId: id,
    line: z.string().trim().min(1).max(MAX_LABEL),
  }),
  z.object({
    kind: z.literal("prose"),
    storyId: id,
    at: sentencePlaceSchema,
    seen: z.string().max(MAX_SENTENCE * 2),
    text: z.string().trim().min(1).max(MAX_SENTENCE).nullable(),
  }),
  z.object({
    kind: z.literal("attribution"),
    assertionId: id,
    actorEntityId: id.nullable(),
    actorLabel: z.string().trim().min(1).max(MAX_LABEL),
  }),
  z.object({
    kind: z.literal("rejudge"),
    claimId: id,
    label: z.enum(trustLabels),
  }),
]);

const FIX_ACTION = {
  merge: "merge",
  move: "move",
  relink: "relink",
  retype: "retype",
  describe: "describe",
  prose: "rewrite",
  attribution: "fix_attribution",
  rejudge: "rejudge",
} as const satisfies Record<OwnerFix["kind"], CaseAction>;

/** The record a precise correction is about, for its case. */
const fixSubject = (fix: OwnerFix): { kind: string; id: string } => {
  switch (fix.kind) {
    case "merge": {
      return { kind: fix.record, id: fix.fromId };
    }
    case "move":
    case "relink":
    case "rejudge": {
      return { kind: "claim", id: fix.claimId };
    }
    case "retype":
    case "describe": {
      return { kind: "entity", id: fix.entityId };
    }
    case "prose": {
      return { kind: "story", id: fix.storyId };
    }
    default: {
      return { kind: "assertion", id: fix.assertionId };
    }
  }
};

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

  // Every source and whether it is being ingested; the table still draws when the pipeline does
  // not answer, without the browser state.
  sources: ownerProcedure
    .output(z.array(sourceTableRowSchema))
    .handler(async ({ context }) => {
      const capture = await context
        .pipeline("/internal/sources")
        .then((body) => pipelineSourcesSchema.parse(body))
        .catch(() => null);
      return loadSourceTable(context.db, capture);
    }),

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

  // What the owner bought at Anthropic, which has no API for the balance (playground.md §7).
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
    .input(z.object({ on: z.boolean(), why: whySchema }))
    .handler(({ context, input }) =>
      withCase(
        context.db,
        {
          action: input.on ? "processing_on" : "processing_off",
          subject: { kind: "setting", id: "live_processing" },
          why: input.why,
          author: context.session.user.id,
        },
        async () => {
          await setLiveProcessing(context.db, input.on);
          return { on: input.on };
        }
      )
    ),

  // Read chosen documents now, while the switch is off: readers start at once, within the day's
  // budget, and the editors follow what they file for a few hours.
  readNow: ownerProcedure
    .input(
      z.object({ ids: z.array(id).min(1).max(MAX_READ_NOW), why: whySchema })
    )
    .output(z.object({ started: z.array(z.string()) }))
    .handler(({ context, input }) =>
      withCases(
        context.db,
        { action: "read_now", why: input.why, author: context.session.user.id },
        input.ids.map((documentId) => ({ kind: "document", id: documentId })),
        async () =>
          z.object({ started: z.array(z.string()) }).parse(
            await context.pipeline("/internal/read-now", {
              documentIds: input.ids,
            })
          ),
        (result, subject) => ({
          outcome: { started: result.started.includes(subject.id) },
        })
      )
    ),

  // Run stories' editors now: to try a new prompt, or after a correction, with the switch off.
  editAgain: ownerProcedure
    .input(
      z.object({ ids: z.array(id).min(1).max(MAX_EDIT_AGAIN), why: whySchema })
    )
    .output(
      z.object({ started: z.array(z.string()), waiting: z.array(z.string()) })
    )
    .handler(({ context, input }) =>
      withCases(
        context.db,
        {
          action: "edit_again",
          why: input.why,
          author: context.session.user.id,
        },
        input.ids.map((storyId) => ({ kind: "story", id: storyId })),
        async () =>
          z
            .object({
              started: z.array(z.string()),
              waiting: z.array(z.string()),
            })
            .parse(
              await context.pipeline("/internal/edit-again", {
                storyIds: input.ids,
              })
            ),
        (result, subject) => ({
          outcome: { started: result.started.includes(subject.id) },
        })
      )
    ),

  // The saved ledgers, the current one's size and the last ledger action (design.md §13.7).
  ledgers: ownerProcedure
    .output(ledgersPageSchema)
    .handler(async ({ context }) =>
      ledgersPageSchema.parse(await context.pipeline("/internal/ledgers"))
    ),

  // Save the ledger, start fresh (saving first) or restore a saved one (saving the current first).
  ledgerAction: ownerProcedure
    .input(
      z.object({
        kind: z.enum(["save", "fresh", "restore"]),
        name: z.string().trim().min(1).max(MAX_NAME),
        restoreId: z.string().min(1).max(MAX_NAME).optional(),
        why: whySchema,
      })
    )
    .output(z.object({ jobId: z.string() }))
    .handler(({ context, input }) =>
      withCase(
        context.db,
        {
          action: `ledger_${input.kind}`,
          subject: { kind: "ledger", id: input.restoreId ?? input.name },
          why: input.why,
          author: context.session.user.id,
        },
        // A refusal (a job running, processing on) reaches the owner as a conflict with its reason.
        async () =>
          z.object({ jobId: z.string() }).parse(
            await context.pipeline("/internal/ledgers/start", {
              kind: input.kind,
              name: input.name,
              restoreId: input.restoreId,
            })
          )
      )
    ),

  // Every job and the model it runs on, with its last week (owner, 8 Dec 2026).
  models: ownerProcedure
    .output(modelsPageSchema)
    .handler(async ({ context }) => {
      const pipeline = pipelineModelsSchema.parse(
        await context.pipeline("/internal/models")
      );
      return loadModelsPage(context.db, pipeline);
    }),

  // Moves a job to another model, or back to its tier's default when no choice is given. The
  // pipeline checks the model against its catalogue and this stage's keys before it is saved.
  chooseModel: ownerProcedure
    .input(
      z.object({
        job: z.string().min(1),
        choice: z
          .object({
            provider: z.string().min(1),
            model: z.string().min(1),
            effort: z.enum([
              "minimal",
              "low",
              "medium",
              "high",
              "xhigh",
              "max",
            ]),
            maxTokens: z.number().int().positive(),
          })
          .nullable(),
        why: whySchema,
      })
    )
    .handler(async ({ context, input }) => {
      if (input.choice) {
        const { problem } = z.object({ problem: z.string().nullable() }).parse(
          await context.pipeline("/internal/models/check", {
            key: input.job,
            choice: input.choice,
          })
        );
        if (problem) {
          throw new ORPCError("BAD_REQUEST", { message: problem });
        }
      }
      return withCase(
        context.db,
        {
          action: "choose_model",
          subject: { kind: "job", id: input.job },
          why: input.why,
          author: context.session.user.id,
        },
        async () => {
          const saved = await modelChoices(context.db);
          const others = Object.entries(
            typeof saved === "object" && saved !== null ? saved : {}
          ).filter(([job]) => job !== input.job);
          await saveModelChoices(
            context.db,
            Object.fromEntries(
              input.choice ? [...others, [input.job, input.choice]] : others
            )
          );
          return { job: input.job, choice: input.choice };
        }
      );
    }),

  // Pauses or resumes several sources at once, one case each with the same reason.
  pauseSources: ownerProcedure
    .input(
      z.object({
        ids: z.array(id).min(1).max(MAX_BULK_SOURCES),
        paused: z.boolean(),
        why: whySchema,
      })
    )
    .handler(({ context, input }) =>
      withCases(
        context.db,
        {
          action: input.paused ? "pause_source" : "resume_source",
          why: input.why,
          author: context.session.user.id,
        },
        input.ids.map((sourceId) => ({ kind: "source", id: sourceId })),
        async () => {
          for (const sourceId of input.ids) {
            // oxlint-disable-next-line no-await-in-loop -- a few updates, in turn as D1 serves them
            await setSourcePaused(context.db, sourceId, input.paused);
          }
          return { ids: input.ids, paused: input.paused };
        }
      )
    ),

  pauseSource: ownerProcedure
    .input(z.object({ id, paused: z.boolean(), why: whySchema }))
    .handler(({ context, input }) =>
      withCase(
        context.db,
        {
          action: input.paused ? "pause_source" : "resume_source",
          subject: { kind: "source", id: input.id },
          why: input.why,
          author: context.session.user.id,
        },
        async () => {
          await setSourcePaused(context.db, input.id, input.paused);
          return { id: input.id, paused: input.paused };
        }
      )
    ),

  // Hide, delete or undo the latest correction of a record, or rename a topic.
  correct: ownerProcedure
    .input(
      z.object({
        kind: z.enum(correctableKinds),
        id,
        action: z.enum(["hide", "delete", "undo", "rename"]),
        why: whySchema,
        // A rename's new name; the Ledger writer checks its length and that no topic has it.
        name: z.string().max(MAX_NAME).optional(),
      })
    )
    .output(receiptSchema)
    .handler(({ context, input }) => {
      const request: CorrectionRequest = {
        key: crypto.randomUUID(),
        author: context.session.user.id,
        subject: { kind: input.kind, id: input.id },
        action: input.action,
        reason: input.why.reason,
        ...(input.name === undefined ? {} : { name: input.name }),
      };
      return withCase(
        context.db,
        {
          action: input.action,
          subject: request.subject,
          why: input.why,
          author: request.author,
        },
        async () =>
          receiptSchema.parse(
            await context.pipeline("/internal/correct", request)
          ),
        (receipt) => ({
          after:
            input.action === "rename"
              ? { name: input.name }
              : { visibility: receipt.visibility },
          outcome: receipt,
        })
      );
    }),

  // "Redo with my note" (learning.md §4): the editor runs again now, and the why is its
  // instruction; the run writes what came of it on the case.
  redo: ownerProcedure
    .input(
      z.object({
        kind: z.enum(["story", "entity"]),
        id,
        why: whySchema,
      })
    )
    .output(z.object({ started: z.boolean(), waiting: z.boolean() }))
    .handler(({ context, input }) =>
      withCase(
        context.db,
        {
          action: "redo",
          subject: { kind: input.kind, id: input.id },
          why: input.why,
          author: context.session.user.id,
        },
        async () =>
          z.object({ started: z.boolean(), waiting: z.boolean() }).parse(
            await context.pipeline("/internal/redo", {
              kind: input.kind,
              id: input.id,
            })
          ),
        // The editor writes `after` itself when it has run.
        (outcome) => ({ outcome })
      )
    ),

  // A precise correction (learning.md §4): the auditor's checked fixes and the owner's own,
  // written by the Ledger writer, each with its why.
  fix: ownerProcedure
    .input(z.object({ fix: ownerFixSchema, why: whySchema }))
    .output(decisionReceiptSchema)
    .handler(({ context, input }) => {
      const request: OwnerFixRequest = {
        key: crypto.randomUUID(),
        author: context.session.user.id,
        fix: input.fix,
        reason: input.why.reason,
      };
      return withCase(
        context.db,
        {
          action: FIX_ACTION[input.fix.kind],
          subject: fixSubject(input.fix),
          why: input.why,
          author: request.author,
        },
        async () =>
          decisionReceiptSchema.parse(
            await context.pipeline("/internal/fix", request)
          ),
        (receipt) => ({ after: input.fix, outcome: receipt })
      );
    }),

  // The owner's verdict on an open flag: confirmed, with the correction it calls for if any, or
  // dismissed as not a problem (learning.md §4).
  flag: ownerProcedure
    .input(
      z.object({
        id,
        verdict: z.enum(["confirm", "dismiss"]),
        correction: z.enum(["hide", "delete"]).nullable().default(null),
        why: whySchema,
      })
    )
    .output(z.object({ receipt: receiptSchema.nullable() }))
    .handler(({ context, input }) =>
      withCase(
        context.db,
        {
          action: input.verdict === "confirm" ? "flag_confirm" : "flag_dismiss",
          subject: { kind: "marker", id: input.id },
          why: input.why,
          author: context.session.user.id,
        },
        async () => {
          const flag = await openFlag(context.db, input.id);
          if (!flag) {
            throw new ORPCError("CONFLICT", {
              message: "This flag is no longer open.",
            });
          }
          const kind = correctableKinds.find((k) => k === flag.subjectKind);
          const fix = input.verdict === "confirm" ? input.correction : null;
          if (fix && !kind) {
            throw new ORPCError("BAD_REQUEST", {
              message: `A ${flag.subjectKind} cannot be hidden or deleted.`,
            });
          }
          const receipt =
            fix && kind
              ? receiptSchema.parse(
                  await context.pipeline("/internal/correct", {
                    key: crypto.randomUUID(),
                    author: context.session.user.id,
                    subject: { kind, id: flag.subjectId },
                    action: fix,
                    reason: input.why.reason,
                  } satisfies CorrectionRequest)
                )
              : null;
          await settleFlag(
            context.db,
            input.id,
            input.verdict === "confirm"
              ? { status: "resolved" }
              : { status: "dismissed", dismissal: input.why.reason }
          );
          return { receipt };
        },
        (result) => ({
          after: {
            flag: input.verdict === "confirm" ? "resolved" : "dismissed",
          },
          outcome: result,
        })
      )
    ),

  // Approve or reject an auditor's proposal. Approved, a hide can be undone; a merge or a move
  // cannot, which the console says before the owner approves.
  decide: ownerProcedure
    .input(
      z.object({
        id,
        decision: z.enum(["approve", "reject"]),
        why: whySchema,
      })
    )
    .output(decisionReceiptSchema)
    .handler(({ context, input }) => {
      const request: DecisionRequest = {
        key: crypto.randomUUID(),
        author: context.session.user.id,
        correctionId: input.id,
        decision: input.decision,
      };
      return withCase(
        context.db,
        {
          action: input.decision,
          subject: { kind: "correction", id: input.id },
          why: input.why,
          author: request.author,
        },
        async () =>
          decisionReceiptSchema.parse(
            await context.pipeline("/internal/decide", request)
          )
      );
    }),

  // Start an audit on tier 1: one story, every story edited since the last "since" audit, or a
  // blind sample of a story's judged claims. Applied fixes and proposals come back as corrections.
  audit: ownerProcedure
    .input(
      z.discriminatedUnion("mode", [
        z.object({ mode: z.literal("story"), storyId: id, why: whySchema }),
        z.object({ mode: z.literal("since"), why: whySchema }),
        z.object({
          mode: z.literal("sample"),
          size: z.number().int().min(MIN_SAMPLE).max(MAX_SAMPLE).optional(),
          why: whySchema,
        }),
      ])
    )
    .output(z.object({ id: z.string() }))
    .handler(({ context, input }) => {
      const { why, ...audit } = input;
      const params: AuditParams = {
        ...audit,
        requestedBy: context.session.user.id,
      };
      return withCase(
        context.db,
        {
          action: "audit",
          subject:
            audit.mode === "story"
              ? { kind: "story", id: audit.storyId }
              : { kind: "audit", id: audit.mode },
          why,
          author: params.requestedBy,
        },
        async () =>
          z
            .object({ id: z.string() })
            .parse(await context.pipeline("/internal/audit", params))
      );
    }),
};
