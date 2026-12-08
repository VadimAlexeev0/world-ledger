import type { Database } from "@world-ledger/db";
import { story } from "@world-ledger/db/schema/ledger";
import { isLiveProcessing } from "@world-ledger/db/settings";
import type { LedgerStatus } from "@world-ledger/views/views/status";
import { and, eq, isNull, sql } from "drizzle-orm";
import { z } from "zod";

const newestRow = z.array(z.object({ at: z.number().nullable() }));

/** When the newest story a reader can open last moved, as home orders them. */
const newestStoryAt = async (db: Database): Promise<number | null> => {
  const [row] = newestRow.parse(
    await db
      .select({
        at: sql`max(coalesce(${story.lastMaterialAt}, ${story.updatedAt}))`,
      })
      .from(story)
      .where(and(eq(story.visibility, "visible"), isNull(story.mergedInto)))
  );
  return row?.at ?? null;
};

/** Whether the ledger is being added to, and how recent its newest story is. */
export const loadLedgerStatus = async (db: Database): Promise<LedgerStatus> => {
  const [live, asOf] = await Promise.all([
    isLiveProcessing(db),
    newestStoryAt(db),
  ]);
  return { live, asOf };
};
