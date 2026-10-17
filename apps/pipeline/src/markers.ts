import type { Database } from "@world-ledger/db";
import { uncertaintyMarker } from "@world-ledger/db/schema/ledger";
import type { MarkerKind, MarkerTarget } from "@world-ledger/db/schema/ledger";
import { newId } from "@world-ledger/ledger/ids";
import { and, eq } from "drizzle-orm";

export interface MarkerInput {
  kind: MarkerKind;
  targetType: MarkerTarget;
  targetId: string;
  message: string;
  detail?: Record<string, unknown>;
}

// Records an uncertainty marker, once per open (kind, target): the system never waits on it.
export const addMarker = async (
  db: Database,
  input: MarkerInput
): Promise<void> => {
  const [open] = await db
    .select({ id: uncertaintyMarker.id })
    .from(uncertaintyMarker)
    .where(
      and(
        eq(uncertaintyMarker.kind, input.kind),
        eq(uncertaintyMarker.targetType, input.targetType),
        eq(uncertaintyMarker.targetId, input.targetId),
        eq(uncertaintyMarker.status, "open")
      )
    )
    .limit(1);
  if (open) {
    return;
  }
  await db.insert(uncertaintyMarker).values({
    id: newId("mk"),
    kind: input.kind,
    targetType: input.targetType,
    targetId: input.targetId,
    message: input.message,
    detail: input.detail ?? null,
  });
};
