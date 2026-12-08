import type { Database } from "@world-ledger/db";
import { document } from "@world-ledger/db/schema/ingest";
import { holdReadNow } from "@world-ledger/db/settings";
import { and, eq, inArray } from "drizzle-orm";

import { ownerReadGate } from "./gate";
import { startReaders } from "./start";

// The owner's "Read now" (owner, 21 Oct 2026): readers on documents the owner picks in the console
// while the switch is off, so stories can be tried before the pipeline runs unattended. They run as
// any reader does, within the day's budget, and the editors follow what they file for a few hours
// (READ_NOW_HOLD_MS). Documents captured and not yet taken up are started, and documents whose
// read failed (an outage, a fault) are read again.

export const MAX_READ_NOW = 20;

export type ReadNowOutcome = { started: string[] } | { refused: string };

export const readNow = async (
  env: Env,
  db: Database,
  documentIds: readonly string[]
): Promise<ReadNowOutcome> => {
  const gate = await ownerReadGate(env, db);
  if (!gate.open) {
    return { refused: `Not started: ${gate.reason}` };
  }
  const rows = await db
    .select({ id: document.id, status: document.status })
    .from(document)
    .where(
      and(
        inArray(document.id, documentIds.slice(0, MAX_READ_NOW)),
        inArray(document.status, ["fetched", "failed"])
      )
    );
  const started = rows.map((row) => row.id);
  if (started.length === 0) {
    return { refused: "None of these documents is waiting to be read" };
  }
  const retried = new Set(
    rows.filter((row) => row.status === "failed").map((row) => row.id)
  );
  // A failed read goes back to waiting, so its new reader takes it up as any other.
  if (retried.size > 0) {
    await db
      .update(document)
      .set({ status: "fetched", failureReason: null })
      .where(
        and(inArray(document.id, [...retried]), eq(document.status, "failed"))
      );
  }
  await holdReadNow(db);
  await startReaders(env, started, retried);
  return { started };
};
