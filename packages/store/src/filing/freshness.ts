import type { Database } from "@world-ledger/db";
import { sql } from "drizzle-orm";

import { ledgerClock } from "../clock";
import {
  MAX_EVENTS,
  describeEvents,
  entityNames,
  eventsSharing,
} from "../events";
import type { EventPick, OccurrenceProbe } from "../events";
import type { FilingConflict } from "./types";

// Two documents about one happening, read side by side, would each open an event. So before
// writing, the writer looks at the events created after the session read its candidates: any that
// shares an entity with an occurrence the filing opens, inside its time window, goes back to the
// session for one more turn, so the two converge without a lock (ARCHITECTURE.md §4).

/** Events the change log touched after `since`, up to `clock`. */
const filedSince = async (
  db: Database,
  since: number,
  clock: number
): Promise<{ ids: string[]; after: number | undefined }> => {
  const rows = await db.all<{ id: string }>(sql`
    select distinct j.value as id
    from change c, json_each(c.touched, '$.event') j
    where c.seq > ${since} and c.seq <= ${clock}`);
  if (rows.length === 0 || since === 0) {
    return { ids: rows.map((r) => r.id), after: undefined };
  }
  // Events the log touched since may be older ones that gained a report; only new ones count.
  const at = await db.get<{ at: number }>(
    sql`select created_at as at from change where seq = ${since}`
  );
  return { ids: rows.map((r) => r.id), after: at?.at };
};

/** The events that conflict with the filing's new events, or null when none does. */
export const freshness = async (
  db: Database,
  probes: OccurrenceProbe[],
  since: number
): Promise<FilingConflict | null> => {
  const probing = probes.filter((p) => p.entityIds.length > 0);
  if (probing.length === 0) {
    return null;
  }
  // Read first, so the conflict acknowledges exactly what it shows.
  const clock = await ledgerClock(db);
  if (clock <= since) {
    return null;
  }
  const filed = await filedSince(db, since, clock);
  if (filed.ids.length === 0) {
    return null;
  }
  const found = await Promise.all(
    probing.map(async (probe) => {
      const sharing = await eventsSharing(db, probe, {
        among: filed.ids,
        ...(filed.after === undefined ? {} : { createdAfter: filed.after }),
      });
      return [probe, sharing.slice(0, MAX_EVENTS)] as const;
    })
  );
  const hit = found.filter(([, picks]) => picks.length > 0);
  if (hit.length === 0) {
    return null;
  }
  const picks = new Map<string, EventPick[]>(
    hit.map(([probe, list]) => [probe.key, list])
  );
  const names = await entityNames(db, [
    ...new Set(hit.flatMap(([probe]) => probe.entityIds)),
  ]);
  const byOccurrence = await describeEvents(
    db,
    hit.map(([probe]) => probe),
    picks,
    { names, prefix: "filed while you worked" }
  );
  return { byOccurrence, clock };
};
