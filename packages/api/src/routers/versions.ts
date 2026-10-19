import { ORPCError } from "@orpc/server";
import {
  ledgerKey,
  ledgerVersionOf,
  ledgerVersions,
  setSiteSlot,
  siteSlot,
} from "@world-ledger/db/ledgers";
import {
  ledgerPipelines,
  ledgerSlots,
  ledgerVersion,
} from "@world-ledger/db/schema/app";
import type { ModelPrice, ModelProvider } from "@world-ledger/db/schema/app";
import type { llmCall } from "@world-ledger/db/schema/ledger";
import { isLiveProcessing } from "@world-ledger/db/settings";
import { stageConfig, stages } from "@world-ledger/llm/config";
import {
  modelChoiceSchema,
  modelProfileSchema,
} from "@world-ledger/llm/profile";
import { eq, sql } from "drizzle-orm";
import { z } from "zod";

import { adminProcedure } from "../index";

const DAY_MS = 86_400_000;

// Slot a is the primary: it is never created, wiped or released (AGENTIC-PLAN §2).
const versionSlot = z.object({ slot: z.enum(["b", "c"]) });

export interface VersionCounts {
  documents: number;
  processed: number;
  events: number;
  claims: number;
  usdToday: number;
}

/** One model either provider offers, as the pipeline reads it from their live lists. */
export interface CatalogModel {
  provider: ModelProvider;
  id: string;
  name: string;
  created: string | null;
  contextLength: number | null;
  maxOutput: number | null;
  price: ModelPrice | null;
  free: boolean;
  structuredOutputs: boolean;
  jsonMode: boolean;
  tools: boolean;
  efforts: string[];
  retiring: string | null;
}

export interface ModelCatalog {
  models: CatalogModel[];
  fetchedAt: string;
  errors: string[];
}

export interface ProbeResult {
  answer: { city: string; quote: string } | null;
  // Whether the quote is the passage's own sentence, character for character.
  verbatim: boolean | null;
  error: string | null;
  calls: CallRow[];
}

type CallRow = typeof llmCall.$inferSelect;

// What each stage runs when a version picks nothing: the code's own tuned choices.
const STAGE_DEFAULTS = stages
  .filter((stage) => stage !== "probe")
  .map((stage) => ({
    stage,
    model: stageConfig[stage].model,
    effort: stageConfig[stage].effort,
  }));

const NO_COUNTS: VersionCounts = {
  documents: 0,
  processed: 0,
  events: 0,
  claims: 0,
  usdToday: 0,
};

/**
 * Ledger versions: the same captured documents processed by different pipelines into separate
 * ledgers, and the one global switch for which the site shows (AGENTIC-PLAN §2).
 */
export const versionsRouter = {
  list: adminProcedure.handler(async ({ context: { core, versionDb } }) => {
    const [versions, site] = await Promise.all([
      ledgerVersions(core),
      siteSlot(core),
    ]);
    const day = Date.now() - DAY_MS;
    const rows = await Promise.all(
      versions.map(async (version) => {
        const db = versionDb(version.slot);
        const [live, [counts]] = await Promise.all([
          isLiveProcessing(db),
          db.all<VersionCounts>(sql`select
            (select count(*) from document) as documents,
            (select count(*) from document where status = 'processed') as processed,
            (select count(*) from event where merged_into is null) as events,
            (select count(*) from claim where superseded_by is null) as claims,
            (select coalesce(sum(cost_usd), 0) from llm_call where created_at >= ${day}) as usdToday`),
        ]);
        return {
          ...version,
          key: ledgerKey(version),
          live,
          counts: counts ?? NO_COUNTS,
        };
      })
    );
    const claimed = new Set(versions.map((v) => v.slot));
    return {
      site,
      versions: rows,
      free: ledgerSlots.filter((slot) => !claimed.has(slot)),
      stages: STAGE_DEFAULTS,
    };
  }),

  // Every model Anthropic and OpenRouter offer now, read from their own lists.
  models: adminProcedure.handler(
    async ({ context: { pipeline } }) =>
      (await pipeline("/internal/models")) as ModelCatalog
  ),

  // The models a version runs: one for every stage and any stage's own; empty, the code's.
  setModels: adminProcedure
    .input(z.object({ slot: z.enum(ledgerSlots), models: modelProfileSchema }))
    .handler(async ({ context: { core }, input }) => {
      const [row] = await core
        .update(ledgerVersion)
        .set({ models: input.models })
        .where(eq(ledgerVersion.slot, input.slot))
        .returning({ slot: ledgerVersion.slot, models: ledgerVersion.models });
      if (!row) {
        throw new ORPCError("NOT_FOUND", { message: "That slot is empty" });
      }
      return row;
    }),

  // One short structured request to a model, recorded as a probe call of the site version.
  probe: adminProcedure
    .input(modelChoiceSchema)
    .handler(async ({ context: { pipeline }, input }): Promise<ProbeResult> => {
      // The pipeline answers in JSON, so the record's time arrives as text.
      const result = (await pipeline("/internal/models/probe", input)) as Omit<
        ProbeResult,
        "calls"
      > & { calls: (CallRow & { createdAt: string })[] };
      return {
        ...result,
        calls: result.calls.map((call) => ({
          ...call,
          createdAt: new Date(call.createdAt),
        })),
      };
    }),

  create: adminProcedure
    .input(
      versionSlot.extend({
        name: z.string().trim().min(1).max(60),
        pipeline: z.enum(ledgerPipelines),
        // Documents discovered from then on are processed by the new version.
        startsAt: z.number().int().nonnegative(),
      })
    )
    .handler(({ context: { pipeline }, input }) =>
      pipeline("/internal/versions/create", input)
    ),

  // Copies what the core captured since the last round and starts processing it now.
  sync: adminProcedure
    .input(versionSlot)
    .handler(({ context: { pipeline }, input }) =>
      pipeline("/internal/versions/sync", input)
    ),

  // Empties the version's ledger; it copies its documents in again and starts over.
  wipe: adminProcedure
    .input(versionSlot)
    .handler(({ context: { pipeline }, input }) =>
      pipeline("/internal/versions/wipe", input)
    ),

  // Empties the slot for another version; the site goes back to the primary if it showed this one.
  release: adminProcedure
    .input(versionSlot)
    .handler(async ({ context: { forgetSite, pipeline }, input }) => {
      const result = await pipeline("/internal/versions/release", input);
      forgetSite();
      return result;
    }),

  setLive: adminProcedure
    .input(z.object({ slot: z.enum(ledgerSlots), on: z.boolean() }))
    .handler(async ({ context: { core, versionPipeline }, input }) => {
      const version = await ledgerVersionOf(core, input.slot);
      if (!version) {
        throw new ORPCError("NOT_FOUND", { message: "That slot is empty" });
      }
      return (await versionPipeline(ledgerKey(version))("/internal/live", {
        on: input.on,
      })) as { live: boolean };
    }),

  // The one global switch: every page, the admin's included, reads the chosen version.
  setSite: adminProcedure
    .input(z.object({ slot: z.enum(ledgerSlots) }))
    .handler(async ({ context: { core, forgetSite }, input }) => {
      const version = await ledgerVersionOf(core, input.slot);
      if (!version) {
        throw new ORPCError("NOT_FOUND", { message: "That slot is empty" });
      }
      await setSiteSlot(core, input.slot);
      forgetSite();
      return { slot: input.slot, name: version.name };
    }),
};
