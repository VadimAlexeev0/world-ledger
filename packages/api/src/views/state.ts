import type { Database } from "@world-ledger/db";
import type { Editorial } from "@world-ledger/reader/contract";
import { createReader } from "@world-ledger/reader/reader";
import type { Reader } from "@world-ledger/reader/reader";
import { emptyRecords } from "@world-ledger/reader/records";
import type { LedgerRecords } from "@world-ledger/reader/records";
import { sql } from "drizzle-orm";
import type { SQL } from "drizzle-orm";

// What one view has loaded so far. The load functions (load-*.ts) each load only what was not
// asked for before, so a view loader can ask for what it needs without tracking what is there;
// then the reader's assembler draws the view from exactly these records (AGENT-LOOP-PLAN.md §11.2).

export type LoadKind =
  | "stories"
  | "editions"
  | "events"
  | "eventsOfStory"
  | "claims"
  | "claimsOfEvent"
  | "assertionsOfClaim"
  | "claimRelationsOfClaim"
  | "documents"
  | "entities"
  | "entityEditions"
  | "rolesOfEvent"
  | "rolesOfEntity"
  | "relations"
  | "relationsOfEntity"
  | "relationClaims"
  | "linksOfStory"
  | "topics"
  | "topicEditions";

export interface ViewState {
  db: Database;
  records: LedgerRecords;
  editorial: Editorial;
  seen: Map<LoadKind, Set<string>>;
  sourcesLoaded: boolean;
}

export const viewState = (db: Database, now = Date.now()): ViewState => ({
  db,
  records: emptyRecords(now),
  editorial: { stories: [], entities: [], topics: [] },
  seen: new Map(),
  sourcesLoaded: false,
});

/** The IDs not asked for before under `kind`, now marked as asked. */
export const fresh = (
  state: ViewState,
  kind: LoadKind,
  ids: Iterable<string>
): string[] => {
  const seen = state.seen.get(kind) ?? new Set<string>();
  state.seen.set(kind, seen);
  const out = [...new Set(ids)].filter((id) => id && !seen.has(id));
  for (const id of out) {
    seen.add(id);
  }
  return out;
};

/** A list bound as one JSON parameter, so D1's limit of 100 parameters never applies. */
export const inList = (ids: Iterable<string>): SQL =>
  sql`(select value from json_each(${JSON.stringify([...ids])}))`;

/** Adds rows not already held, by a key. */
export const addNew = <T>(
  list: T[],
  rows: readonly T[],
  key: (row: T) => string
): void => {
  const known = new Set(list.map(key));
  for (const row of rows) {
    const k = key(row);
    if (!known.has(k)) {
      known.add(k);
      list.push(row);
    }
  }
};

/** The assembler over everything the view loaded. */
export const readerOf = (state: ViewState): Reader =>
  createReader(state.records, state.editorial);
