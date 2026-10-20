import type { Database } from "@world-ledger/db";
import { sql } from "drizzle-orm";

import { inList } from "./statements";

// A record merged into another lives on as a pointer: a reference follows merged_into to the
// record it now is. A deleted record, or one that never existed, resolves to null.

export const mergeableKinds = [
  "entity",
  "event",
  "story",
  "claim",
  "relation",
] as const;
export type MergeableKind = (typeof mergeableKinds)[number];

// A chain longer than this is a loop someone wrote by mistake.
const MAX_HOPS = 8;

interface PointerRow {
  id: string;
  mergedInto: string | null;
  visibility: string;
}

const pointers = (
  db: Database,
  kind: MergeableKind,
  ids: string[]
): Promise<PointerRow[]> =>
  db.all<PointerRow>(sql`
    select id, merged_into as mergedInto, visibility
    from ${sql.identifier(kind)} where id in ${inList(ids)}`);

/** Each ID followed along merged_into to the live record it now is, or null. */
export const liveIds = async (
  db: Database,
  kind: MergeableKind,
  ids: readonly string[]
): Promise<Map<string, string | null>> => {
  const live = new Map<string, string | null>();
  // Each asked ID → where its chain has reached.
  let reached = new Map(ids.map((id) => [id, id]));
  for (let hop = 0; hop < MAX_HOPS && reached.size > 0; hop += 1) {
    // oxlint-disable-next-line no-await-in-loop -- each hop reads where the previous one pointed
    const rows = await pointers(db, kind, [...new Set(reached.values())]);
    const byId = new Map(rows.map((row) => [row.id, row]));
    const next = new Map<string, string>();
    for (const [asked, at] of reached) {
      const row = byId.get(at);
      if (row?.mergedInto) {
        next.set(asked, row.mergedInto);
      } else {
        live.set(asked, row && row.visibility !== "deleted" ? row.id : null);
      }
    }
    reached = next;
  }
  for (const asked of reached.keys()) {
    live.set(asked, null);
  }
  return live;
};
