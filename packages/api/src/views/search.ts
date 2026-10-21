import type { Database } from "@world-ledger/db";
import { ftsQuery } from "@world-ledger/reader/search";
import type { SearchMatch } from "@world-ledger/reader/search";
import { searchKinds } from "@world-ledger/reader/views/search";
import type { SearchKind, SearchView } from "@world-ledger/reader/views/search";
import { sql } from "drizzle-orm";
import { z } from "zod";

import { loadClaims, loadEvents } from "./load-claims";
import { loadEntities } from "./load-entities";
import { loadStories } from "./load-stories";
import { readerOf, viewState } from "./state";

// Server search over the FTS5 `search` table (ARCHITECTURE.md §3): words, each a prefix, all
// required, ranked by bm25 within each kind of record. A record can have several rows (an entity
// has one per alias), so each counts once, at its best row. The best few of each kind are loaded
// and drawn as result rows by the assembler; the counts are of every record that matched.

const rowSchema = z.object({
  kind: z.string(),
  id: z.string(),
  total: z.number(),
});

const isKind = (kind: string): kind is SearchKind =>
  searchKinds.some((k) => k === kind);

export const loadSearchView = async (
  db: Database,
  query: string,
  perGroup: number,
  now = Date.now()
): Promise<SearchView> => {
  const match = ftsQuery(query);
  if (!match) {
    return { query, groups: [] };
  }
  const rows = await db.all(sql`
    select kind, id, total from (
      select kind, id,
        row_number() over (partition by kind order by best, id) as n,
        count(*) over (partition by kind) as total
      from (
        select kind, id, min(rank) as best
        from search where search match ${match}
        group by kind, id
      )
    )
    where n <= ${perGroup}
    order by kind, n`);
  const matches: SearchMatch[] = [];
  const totals: Partial<Record<SearchKind, number>> = {};
  // Kinds the reader does not search (topics, say) are skipped, not refused.
  for (const row of z.array(rowSchema).parse(rows)) {
    if (isKind(row.kind)) {
      matches.push({ kind: row.kind, id: row.id });
      totals[row.kind] = row.total;
    }
  }
  const ids = (kind: SearchKind) =>
    matches.filter((m) => m.kind === kind).map((m) => m.id);
  const state = viewState(db, now);
  await loadStories(state, ids("story"));
  await loadEntities(state, ids("entity"));
  await loadEvents(state, { ids: ids("event") });
  // An event's row shows whether what it rests on is disputed.
  await loadClaims(state, { ids: ids("claim"), eventIds: ids("event") });
  return readerOf(state).results(query, matches, perGroup, totals);
};
