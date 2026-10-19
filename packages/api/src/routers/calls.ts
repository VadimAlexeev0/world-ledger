import { llmCall } from "@world-ledger/db/schema/ledger";
import { and, desc, eq, gte, lt, sql } from "drizzle-orm";
import { z } from "zod";

import { adminProcedure } from "../index";

const DAY_MS = 86_400_000;
const PAGE = 50;
// Stages offered as filters: those called in this many days.
const STAGE_DAYS = 14;

/** What AI Gateway logged of one model request (the pipeline's `/internal/gateway-log`). */
export interface GatewayLog {
  id: string;
  provider: string;
  model: string;
  path: string;
  status: number;
  success: boolean;
  cached: boolean;
  durationMs: number;
  tokensIn: number | null;
  tokensOut: number | null;
  costUsd: number | null;
  metadata: Record<string, string | number | boolean | null>;
  requestSize: number;
  requestHead: string | null;
  requestComplete: boolean;
  responseSize: number;
  responseHead: string | null;
  responseComplete: boolean;
  createdAt: string;
}

export const callOutcomes = ["all", "failed", "retried"] as const;

const outcomeIs = {
  all: undefined,
  failed: sql`${llmCall.error} is not null`,
  retried: sql`json_array_length(${llmCall.attempts}) > 1`,
} as const;

export const callsRouter = {
  // Newest first; each row carries its HTTP attempts and their gateway logs' IDs.
  list: adminProcedure
    .input(
      z.object({
        stage: z.string().nullish(),
        outcome: z.enum(callOutcomes).default("all"),
        cursor: z.string().nullish(),
      })
    )
    .handler(async ({ context: { db }, input }) => {
      const rows = await db
        .select()
        .from(llmCall)
        .where(
          and(
            input.stage ? eq(llmCall.stage, input.stage) : undefined,
            outcomeIs[input.outcome],
            input.cursor ? lt(llmCall.id, input.cursor) : undefined
          )
        )
        .orderBy(desc(llmCall.id))
        .limit(PAGE + 1);
      const page = rows.slice(0, PAGE);
      return {
        items: page,
        nextCursor: rows.length > PAGE ? (page.at(-1)?.id ?? null) : null,
      };
    }),

  stages: adminProcedure.handler(async ({ context: { db } }) => {
    const rows = await db
      .selectDistinct({ stage: llmCall.stage })
      .from(llmCall)
      .where(gte(llmCall.createdAt, new Date(Date.now() - STAGE_DAYS * DAY_MS)))
      .orderBy(llmCall.stage);
    return rows.map((row) => row.stage);
  }),

  // Read from the gateway on demand: prompts and responses are not kept in the ledger.
  gatewayLog: adminProcedure
    .input(z.object({ logId: z.string().min(1) }))
    .handler(
      async ({ context: { pipeline }, input }) =>
        (await pipeline("/internal/gateway-log", input)) as GatewayLog | null
    ),
};
