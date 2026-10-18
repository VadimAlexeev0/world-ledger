import type { Database } from "@world-ledger/db";
import { correction } from "@world-ledger/db/schema/ledger";
import type { TrustLabel } from "@world-ledger/db/schema/ledger";
import { and, desc, eq } from "drizzle-orm";

/** The owner's latest label override for a claim or thesis, if any: it outranks the rules (D21). */
export const labelOverrideFor = async (
  db: Database,
  targetType: "claim" | "thesis",
  targetId: string
): Promise<TrustLabel | null> => {
  const [latest] = await db
    .select({ payload: correction.payload })
    .from(correction)
    .where(
      and(
        eq(correction.kind, "label_override"),
        eq(correction.targetType, targetType),
        eq(correction.targetId, targetId)
      )
    )
    .orderBy(desc(correction.createdAt))
    .limit(1);
  return (
    (latest?.payload as { label: TrustLabel | null } | undefined)?.label ?? null
  );
};
