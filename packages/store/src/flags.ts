import type { Database } from "@world-ledger/db";
import { marker } from "@world-ledger/db/schema/ledger";
import { and, eq } from "drizzle-orm";

// The owner's verdict on a flag (LEARNING-PLAN.md §4): confirmed, it is resolved, with the
// correction it called for made beside it; dismissed, it records why it was not a problem.

export interface OpenFlag {
  id: string;
  subjectKind: string;
  subjectId: string;
  kind: string;
}

/** A flag that is still open, or null. */
export const openFlag = async (
  db: Database,
  id: string
): Promise<OpenFlag | null> => {
  const [row] = await db
    .select({
      id: marker.id,
      subjectKind: marker.subjectKind,
      subjectId: marker.subjectId,
      kind: marker.kind,
    })
    .from(marker)
    .where(and(eq(marker.id, id), eq(marker.status, "open")));
  return row ?? null;
};

/** Settles an open flag; false when it was no longer open. */
export const settleFlag = async (
  db: Database,
  id: string,
  verdict: { status: "resolved" } | { status: "dismissed"; dismissal: string },
  now = () => new Date()
): Promise<boolean> => {
  const settled = await db
    .update(marker)
    .set({
      status: verdict.status,
      dismissal: verdict.status === "dismissed" ? verdict.dismissal : null,
      resolvedAt: now(),
    })
    .where(and(eq(marker.id, id), eq(marker.status, "open")))
    .returning({ id: marker.id });
  return settled.length > 0;
};
