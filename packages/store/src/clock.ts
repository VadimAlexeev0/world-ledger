import type { Database } from "@world-ledger/db";
import { toleranceMs } from "@world-ledger/ledger/contracts/check-file";
import type { TimePrecision } from "@world-ledger/ledger/vocabulary";
import { sql } from "drizzle-orm";

// The ledger clock is the sequence number of the latest change: a reader notes it when it loads
// candidates, and the writer looks at what was filed after it.

export const ledgerClock = async (db: Database): Promise<number> => {
  const row = await db.get<{ clock: number }>(
    sql`select coalesce(max(seq), 0) as clock from change`
  );
  return row?.clock ?? 0;
};

const WEEK_MS = 7 * 86_400_000;

/**
 * How far either side of an occurrence's date an event can be and still be offered as the same
 * happening: the filing's time guard for its precision, and never less than a week.
 */
export const windowMs = (precision: TimePrecision): number =>
  Math.max(toleranceMs(precision), WEEK_MS);
