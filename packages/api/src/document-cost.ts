import type { Database } from "@world-ledger/db";
import { llmCall } from "@world-ledger/db/schema/ledger";
import { and, desc, eq, gte, notLike, sql } from "drizzle-orm";

const RATE_DOCUMENTS = 200;
// Trial calls carry this in their prompt version and are left out of the ledger's spend.
export const TRIAL_CALL = "%+trial-%";

/**
 * What processing a captured document costs, measured: the spend since the oldest of the latest
 * triage calls, over the documents those calls judged (each document is triaged once, rejected
 * ones included). Event-level work that follows a document's own calls falls in the same span.
 * Trial calls are left out.
 */
export const measureDocumentCost = async (db: Database) => {
  const triaged = await db
    .select({ at: llmCall.createdAt })
    .from(llmCall)
    .where(
      and(
        eq(llmCall.stage, "triage"),
        notLike(llmCall.promptVersion, TRIAL_CALL)
      )
    )
    .orderBy(desc(llmCall.createdAt))
    .limit(RATE_DOCUMENTS);
  const from = triaged.at(-1)?.at;
  if (!from) {
    return null;
  }
  const [spend] = await db
    .select({ usd: sql<number>`coalesce(sum(${llmCall.costUsd}), 0)` })
    .from(llmCall)
    .where(
      and(
        gte(llmCall.createdAt, from),
        notLike(llmCall.promptVersion, TRIAL_CALL)
      )
    );
  const usd = spend?.usd ?? 0;
  return {
    documents: triaged.length,
    usd,
    from,
    perDocument: usd / triaged.length,
  };
};
