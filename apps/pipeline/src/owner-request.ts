import { createDb } from "@world-ledger/db";
import {
  OWNER_REQUEST_DONE,
  takeOwnerRequest,
  writeSetting,
} from "@world-ledger/db/settings";
import { z } from "zod";

import { editAgain } from "./editor/again";
import { readNow } from "./reader/read-now";

// Work asked of production through its database (owner, 21 Oct 2026: "Make sure all our trials are
// run on production database"). Whoever may write the stage's D1, as the owner's development
// sessions may, sets `setting.owner_request` to {"read": [document IDs], "edit": [story IDs]}; the
// next cron takes it up through the console's own paths ("Read now", "Edit again"), so every write
// still goes through the Ledger writer and the Workflows, and records how it went beside it.

const requestSchema = z.strictObject({
  read: z.array(z.string()).default([]),
  edit: z.array(z.string()).default([]),
});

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
      }
    : { invalid: request.error.message };
  await writeSetting(
    db,
    OWNER_REQUEST_DONE,
    JSON.stringify({ at: Date.now(), ...outcome })
  );
};
