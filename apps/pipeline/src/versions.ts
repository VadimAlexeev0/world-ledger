import { createDb } from "@world-ledger/db";
import type { Database } from "@world-ledger/db";
import {
  PRIMARY_SLOT,
  ledgerKey,
  ledgerVersions,
  setSiteSlot,
  siteSlot,
} from "@world-ledger/db/ledgers";
import type { LedgerVersion } from "@world-ledger/db/ledgers";
import { ledgerPipelines, ledgerVersion } from "@world-ledger/db/schema/app";
import { claim, entity, event, thesis } from "@world-ledger/db/schema/ledger";
import { eq } from "drizzle-orm";
import { z } from "zod";

import { forgetVersions, ledgerEnv } from "./ledger-env";

// Children before parents. A version's database holds only copies and its own work, so all of it goes.
const VERSION_TABLES = [
  "entity_pair",
  "assessment",
  "assertion",
  "claim_relation",
  "thesis_claim",
  "thesis",
  "event_update",
  "event_link",
  "event_topic",
  "event_entity",
  "event_document",
  "integration_receipt",
  "claim",
  "mention",
  "entity_alias",
  "entity",
  "event",
  "topic",
  "extraction",
  "document_sketch",
  "uncertainty_marker",
  "correction",
  "eval_result",
  "eval_run",
  "gold_label",
  "gold_document",
  "gold_bundle",
  "llm_call",
  "setting",
  "document",
  "source",
];

const VECTOR_DELETE_CHUNK = 500;

const deleteVectors = async (index: VectorizeIndex, ids: string[]) => {
  for (let i = 0; i < ids.length; i += VECTOR_DELETE_CHUNK) {
    // oxlint-disable-next-line no-await-in-loop -- Vectorize rate-limits writes
    await index.deleteByIds(ids.slice(i, i + VECTOR_DELETE_CHUNK));
  }
};

const ids = (rows: { id: string }[]) => rows.map((row) => row.id);

/** Empties a version past the primary: its vectors, then every row of its database. */
const clearVersion = async (env: Env) => {
  const db = createDb(env);
  const [entities, events, claims, theses] = await Promise.all([
    db.select({ id: entity.id }).from(entity),
    db.select({ id: event.id }).from(event),
    db.select({ id: claim.id }).from(claim),
    db.select({ id: thesis.id }).from(thesis),
  ]);
  await deleteVectors(env.ENTITY_INDEX, ids(entities));
  await deleteVectors(env.EVENT_INDEX, ids(events));
  // Claims and theses share an index.
  await deleteVectors(env.CLAIM_INDEX, [...ids(claims), ...ids(theses)]);
  // One batch is one transaction, so deferred foreign keys are checked once everything is gone.
  await env.DB.batch([
    env.DB.prepare("PRAGMA defer_foreign_keys = true"),
    ...VERSION_TABLES.map((table) => env.DB.prepare(`delete from ${table}`)),
  ]);
};

// Slot a is the primary and never created, wiped or released from here.
const slotSchema = z.enum(["b", "c"]);

const createSchema = z.object({
  slot: slotSchema,
  name: z.string().trim().min(1).max(60),
  pipeline: z.enum(ledgerPipelines),
  // Documents discovered from then on are copied in; earlier backfills.
  startsAt: z.number().int().nonnegative(),
});

const versionOf = async (core: Database, slot: LedgerVersion["slot"]) => {
  const versions = await ledgerVersions(core);
  const version = versions.find((v) => v.slot === slot);
  if (!version) {
    throw new Error(`Slot ${slot} holds no version`);
  }
  return version;
};

// A wipe retires the generation first, so queued and running work for it stops writing.
const wipe = async (env: Env, core: Database, version: LedgerVersion) => {
  const old = ledgerEnv(env, ledgerKey(version));
  await core
    .update(ledgerVersion)
    .set({
      generation: version.generation + 1,
      copiedAt: 0,
      copiedId: "",
    })
    .where(eq(ledgerVersion.slot, version.slot));
  forgetVersions();
  await clearVersion(old);
};

/**
 * Creating, wiping and releasing ledger versions past the primary (AGENTIC-PLAN §2). Slot a is
 * the primary, in the core database, and is never wiped from here. A new version holds nothing
 * until its first round copies in sources and documents; `runVersion` is passed in so a sync
 * can start that round at once.
 */
export const handleVersion = async (
  env: Env,
  pathname: string,
  body: Record<string, unknown>,
  runVersion: (env: Env, version: LedgerVersion) => Promise<void>
) => {
  const core = createDb(env);
  const action = pathname.slice("/internal/versions/".length);
  if (action === "create") {
    const input = createSchema.parse(body);
    const [row] = await core
      .insert(ledgerVersion)
      .values({ ...input, startsAt: new Date(input.startsAt), generation: 1 })
      .onConflictDoNothing()
      .returning();
    if (!row) {
      throw new Error(`Slot ${input.slot} already holds a version`);
    }
    forgetVersions();
    return { slot: row.slot };
  }
  const slot = slotSchema.parse(body.slot);
  const version = await versionOf(core, slot);
  if (action === "sync") {
    await runVersion(ledgerEnv(env, ledgerKey(version)), version);
    return { ok: true };
  }
  if (action === "wipe") {
    await wipe(env, core, version);
    return { ok: true };
  }
  if (action === "release") {
    if ((await siteSlot(core)) === slot) {
      await setSiteSlot(core, PRIMARY_SLOT);
    }
    await wipe(env, core, version);
    await core.delete(ledgerVersion).where(eq(ledgerVersion.slot, slot));
    forgetVersions();
    return { ok: true };
  }
  throw new Error(`Unknown version action ${action}`);
};
