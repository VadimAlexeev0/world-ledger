import { createDb } from "@world-ledger/db";
import type { Database } from "@world-ledger/db";
import { entity } from "@world-ledger/db/schema/ledger";
import {
  holdReadNow,
  OWNER_REQUEST_DONE,
  takeOwnerRequest,
  writeSetting,
} from "@world-ledger/db/settings";
import { caseScopes, faultKinds } from "@world-ledger/domain/vocabulary";
import { trialCase } from "@world-ledger/store/cases/record";
import { DEFAULT_ADVISOR_ROUNDS } from "@world-ledger/store/playground/advisor";
import { and, inArray, isNull } from "drizzle-orm";
import { z } from "zod";

import { editAgain } from "./editor/again";
import { startTeacher } from "./learning/start";
import { EUROPE } from "./placement";
import { checkRewind, checkScratchLedger } from "./playground/check";
import { startAdvisor, startPlayground } from "./playground/start";
import { readNow } from "./reader/read-now";
import { stoppedBy } from "./stopped";

// Work asked of production through its database (owner, 21 Oct 2026: "Make sure all our trials are
// run on production database"). Whoever may write the stage's D1, as the owner's development
// sessions may, sets `setting.owner_request` to {"read": [document IDs], "edit": [story IDs],
// "entities": [entity IDs]}; the
// next cron takes it up through the console's own paths ("Read now", "Edit again"), so every write
// still goes through the Ledger writer and the Workflows, and records how it went beside it.

// Entities go to their editors after the usual quiet spell, at most this many a request.
const MAX_ENTITIES = 500;

const requestSchema = z.strictObject({
  read: z.array(z.string()).default([]),
  edit: z.array(z.string()).default([]),
  entities: z.array(z.string()).max(MAX_ENTITIES).default([]),
  // The playground's scratch ledger, tried on production's data (PLAYGROUND-PLAN.md §6, step 1).
  scratchCheck: z.boolean().default(false),
  // The rewind measured on production's data: documents production read (LEARNING-PLAN.md §7).
  rewindCheck: z.array(z.string()).max(20).default([]),
  // A playground run started from a development session (PLAYGROUND-PLAN.md §5): its subject and
  // its columns' configurations, which the store validates.
  playground: z
    .object({
      subject: z.object({
        kind: z.enum(["document", "story", "entity"]),
        id: z.string().min(1).max(64),
      }),
      columns: z.array(z.unknown()),
      note: z.string().max(500).optional(),
    })
    .optional(),
  // The advisor started from a development session, from a finished column (PLAYGROUND-PLAN.md §3.4).
  advise: z
    .object({
      baseColumnId: z.string().min(1).max(64),
      agent: z.enum(["reader", "storyEditor", "entityEditor"]),
      goal: z.string().min(1).max(2000),
      maxRounds: z.number().int().min(1).default(DEFAULT_ADVISOR_ROUNDS),
    })
    .optional(),
  // A development session's cases, to try the learning loop (LEARNING-PLAN.md §11, step 12).
  trialCases: z
    .array(
      z.object({
        subject: z.object({
          kind: z.string().min(1).max(32),
          id: z.string().min(1).max(64),
        }),
        reason: z.string().min(1).max(2000),
        fault: z.enum(faultKinds),
        scope: z.enum(caseScopes),
      })
    )
    .max(20)
    .default([]),
  // The teacher on the trial cases: a trial run, which reads only them.
  teach: z.object({ reason: z.string().min(1).max(500) }).optional(),
});

/** Each trial case written in turn, since D1 serves one query at a time; a failure is reported. */
const trialCases = async (
  db: Database,
  cases: z.infer<typeof requestSchema>["trialCases"]
) => {
  const written: unknown[] = [];
  for (const c of cases) {
    written.push(
      // oxlint-disable-next-line no-await-in-loop -- one case at a time
      await trialCase(db, c.subject, {
        reason: c.reason,
        fault: c.fault,
        scope: c.scope,
      }).catch((error: unknown) => ({
        subject: c.subject.id,
        failed: stoppedBy(error),
      }))
    );
  }
  return written;
};

/** The scratch ledger's check, or why it failed: a failure is the finding, not a crash. */
const scratchCheck = async (env: Env) => {
  try {
    return await checkScratchLedger(env);
  } catch (error) {
    return { failed: stoppedBy(error) };
  }
};

// D1 binds at most 100 parameters a query.
const ID_CHUNK = 90;

/** Entities still in the ledger, marked for their editors, which follow while the hold lasts. */
const reprofile = async (env: Env, db: Database, ids: readonly string[]) => {
  const chunks = Array.from(
    { length: Math.ceil(ids.length / ID_CHUNK) },
    (_, i) => ids.slice(i * ID_CHUNK, (i + 1) * ID_CHUNK)
  );
  const found = await Promise.all(
    chunks.map((chunk) =>
      db
        .select({ id: entity.id })
        .from(entity)
        .where(and(inArray(entity.id, chunk), isNull(entity.mergedInto)))
    )
  );
  const rows = found.flat();
  if (rows.length === 0) {
    return { marked: 0 };
  }
  await holdReadNow(db);
  return {
    marked: await env.LEDGER.getByName("global", EUROPE).reprofile(
      rows.map((r) => r.id)
    ),
  };
};

export const runOwnerRequest = async (env: Env): Promise<void> => {
  const db = createDb(env);
  const raw = await takeOwnerRequest(db);
  if (raw === null) {
    return;
  }
  const request = requestSchema.safeParse(raw);
  const outcome = request.success
    ? {
        read:
          request.data.read.length > 0
            ? await readNow(env, db, request.data.read)
            : null,
        edit:
          request.data.edit.length > 0
            ? await editAgain(env, db, request.data.edit)
            : null,
        entities:
          request.data.entities.length > 0
            ? await reprofile(env, db, request.data.entities)
            : null,
        scratchCheck: request.data.scratchCheck
          ? await scratchCheck(env)
          : null,
        rewindCheck:
          request.data.rewindCheck.length > 0
            ? await checkRewind(env, request.data.rewindCheck).catch(
                (error: unknown) => ({ failed: stoppedBy(error) })
              )
            : null,
        playground: request.data.playground
          ? await startPlayground(env, {
              subject: request.data.playground.subject,
              // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- createRun validates each column
              columns: request.data.playground.columns as never[],
              startedBy: "session",
              note: request.data.playground.note ?? null,
            }).catch((error: unknown) => ({ failed: stoppedBy(error) }))
          : null,
        trialCases:
          request.data.trialCases.length > 0
            ? await trialCases(db, request.data.trialCases)
            : null,
        teach: request.data.teach
          ? await startTeacher(env, {
              startedBy: "session",
              reason: request.data.teach.reason,
              trial: true,
            }).catch((error: unknown) => ({ failed: stoppedBy(error) }))
          : null,
        advise: request.data.advise
          ? await startAdvisor(env, {
              ...request.data.advise,
              startedBy: "session",
            }).catch((error: unknown) => ({ failed: stoppedBy(error) }))
          : null,
      }
    : { invalid: request.error.message };
  await writeSetting(
    db,
    OWNER_REQUEST_DONE,
    JSON.stringify({ at: Date.now(), ...outcome })
  );
};
