import type { LedgerVersion } from "@world-ledger/db/ledgers";
import { uncertaintyMarker } from "@world-ledger/db/schema/ledger";
import { and, desc, eq, gte } from "drizzle-orm";

import type { Services } from "../services";

const DAY_MS = 86_400_000;
const MAX_LISTED = 50;

/** Daily email of new uncertainty markers (§5.4), one per ledger version that has any. */
export const sendMarkerDigest = async (
  { db, env }: Services,
  version: Pick<LedgerVersion, "slot" | "name">
): Promise<void> => {
  const markers = await db
    .select()
    .from(uncertaintyMarker)
    .where(
      and(
        eq(uncertaintyMarker.status, "open"),
        gte(uncertaintyMarker.createdAt, new Date(Date.now() - DAY_MS))
      )
    )
    .orderBy(desc(uncertaintyMarker.createdAt));
  if (markers.length === 0) {
    return;
  }
  const counts = new Map<string, number>();
  for (const m of markers) {
    counts.set(m.kind, (counts.get(m.kind) ?? 0) + 1);
  }
  const lines = markers
    .slice(0, MAX_LISTED)
    .map((m) => `- [${m.kind}] ${m.message} (${m.targetType} ${m.targetId})`);
  const text = [
    `${markers.length} new uncertainty markers in the last 24 hours.`,
    "",
    ...[...counts.entries()].map(([kind, n]) => `${kind}: ${n}`),
    "",
    ...lines,
    markers.length > MAX_LISTED
      ? `…and ${markers.length - MAX_LISTED} more.`
      : "",
    "",
    `Review: ${env.WEB_URL}/admin/markers`,
  ].join("\n");
  await env.EMAIL.send({
    from: { name: "World Ledger", email: env.DIGEST_SENDER },
    to: env.OWNER_EMAIL,
    subject: `World Ledger${version.slot === "a" ? "" : ` (${version.name})`}: ${markers.length} uncertainty markers`,
    text,
  });
};
