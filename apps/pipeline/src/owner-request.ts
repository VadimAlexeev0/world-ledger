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
import { correctableKinds } from "@world-ledger/store/correct";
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
// A handful of hides at a time, each a correction the owner reviews.
const MAX_HIDES = 20;

const requestSchema = z.strictObject({
  read: z.array(z.string()).default([]),
  edit: z.array(z.string()).default([]),
  entities: z.array(z.string()).max(MAX_ENTITIES).default([]),
  // The playground's scratch ledger, tried on production's data (playground.md §6).
  scratchCheck: z.boolean().default(false),
  // The rewind measured on production's data: documents production read (learning.md §7).
  rewindCheck: z.array(z.string()).max(20).default([]),
  // A playground run started from a development session (playground.md §5): its subject and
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
  // The advisor started from a development session, from a finished column (playground.md §3.4).
  advise: z
    .object({
      baseColumnId: z.string().min(1).max(64),
      agent: z.enum(["reader", "storyEditor", "entityEditor"]),
      goal: z.string().min(1).max(2000),
      maxRounds: z.number().int().min(1).default(DEFAULT_ADVISOR_ROUNDS),
    })
    .optional(),
  // A development session's cases, to try the learning loop (learning.md §11).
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
  // Records a development session hides through the console's own correction (owner, 8 Dec
  // 2026: patching sloppy records is allowed): append-only, with its reason, and the owner can
  // undo each from the console (operations.md).
  hide: z
    .array(
      z.object({
        kind: z.enum(correctableKinds),
        id: z.string().min(1).max(64),
        reason: z.string().min(1).max(500),
      })
    )
    .max(MAX_HIDES)
    .default([]),
  // Duplicates a development session merges through the owner's precise fix (owner, 9 Dec 2026:
  // the name key's change left entities such as "Yashar party" and "Yashar" to merge).
  merge: z
    .array(
      z.object({
        record: z.enum(["claim", "event", "story", "entity"]),
        fromId: z.string().min(1).max(64),
        intoId: z.string().min(1).max(64),
        reason: z.string().min(1).max(500),
      })
    )
    .max(MAX_HIDES)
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

/** Each hide in turn through the writer, which serves one at a time; a failure is reported. */
const hide = async (
  env: Env,
  hides: z.infer<typeof requestSchema>["hide"],
  at: number
) => {
  const writer = env.LEDGER.getByName("global", EUROPE);
  const done: unknown[] = [];
  for (const h of hides) {
    done.push(
      // oxlint-disable-next-line no-await-in-loop -- the writer applies one correction at a time
      await writer
        .correct({
          key: `session:${at}:${h.kind}:${h.id}`,
          author: "session",
          subject: { kind: h.kind, id: h.id },
          action: "hide",
          reason: h.reason,
        })
        .catch((error: unknown) => ({ id: h.id, failed: stoppedBy(error) }))
    );
  }
  return done;
};

/** Each merge in turn through the writer, as the owner's own fix; a failure is reported. */
const merge = async (
  env: Env,
  merges: z.infer<typeof requestSchema>["merge"],
  at: number
) => {
  const writer = env.LEDGER.getByName("global", EUROPE);
  const done: unknown[] = [];
  for (const m of merges) {
    done.push(
      // oxlint-disable-next-line no-await-in-loop -- the writer applies one correction at a time
      await writer
        .fix({
          key: `session:${at}:merge:${m.fromId}`,
          author: "session",
          fix: {
            kind: "merge",
            record: m.record,
            fromId: m.fromId,
            intoId: m.intoId,
          },
          reason: m.reason,
        })
        .catch((error: unknown) => ({ id: m.fromId, failed: stoppedBy(error) }))
    );
  }
  return done;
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
        hide:
          request.data.hide.length > 0
            ? await hide(env, request.data.hide, Date.now())
            : null,
        merge:
          request.data.merge.length > 0
            ? await merge(env, request.data.merge, Date.now())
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
