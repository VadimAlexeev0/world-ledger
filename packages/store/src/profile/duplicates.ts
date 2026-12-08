import type { DuplicateCandidate } from "@world-ledger/agents/entity-editor/ports";
import type { Database } from "@world-ledger/db";
import {
  distinctiveWords,
  familyTypes,
  namesAreNear,
} from "@world-ledger/domain/entity-names";
import type { EntityType } from "@world-ledger/domain/vocabulary";
import { sql } from "drizzle-orm";

import { inList } from "../statements";

// Entities that may be the same thing as the one being edited, for the editor to judge: of a type
// that can be the same thing, with names near enough (most of the shorter name's distinctive words
// shared), or sharing a distinctive word and an event. Code never merges these; the editor proposes
// and the auditor decides. Only an exact Wikidata match merges, in the writer.

const MAX_CANDIDATES = 8;
const MAX_HITS = 60;
const MAX_WORDS = 8;

interface Row {
  id: string;
  name: string;
  type: EntityType;
  qid: string | null;
  description: string | null;
  aliases: string | null;
  shared: number;
}

/** Live entities whose names or aliases share a distinctive word with these names. */
const sharingWords = (
  db: Database,
  entityId: string,
  words: string[],
  types: EntityType[]
): Promise<Row[]> => {
  if (words.length === 0) {
    return Promise.resolve([]);
  }
  const query = words
    .slice(0, MAX_WORDS)
    .map((w) => `"${w}"`)
    .join(" OR ");
  return db.all<Row>(sql`
    with hits as (
      select distinct id from search where search match ${query} and kind = 'entity'
      limit ${MAX_HITS}
    )
    select x.id, x.name, x.type, x.qid, x.description,
      (select json_group_array(distinct alias) from entity_alias a where a.entity_id = x.id) as aliases,
      (select count(distinct a.event_id) from event_entity a join event_entity b on b.event_id = a.event_id
        where a.entity_id = x.id and b.entity_id = ${entityId}) as shared
    from hits h join entity x on x.id = h.id
    where x.id != ${entityId} and x.merged_into is null and x.visibility != 'deleted'
      and x.type in ${inList(types)}`);
};

/** Possible duplicates of an entity, nearest first. */
export const duplicateCandidates = async (
  db: Database,
  entity: { id: string; type: EntityType; names: string[] }
): Promise<DuplicateCandidate[]> => {
  const mine = distinctiveWords(entity.names);
  const rows = await sharingWords(
    db,
    entity.id,
    [...mine],
    familyTypes(entity.type)
  );
  const found = rows.flatMap((row) => {
    const names = [
      row.name,
      ...(row.aliases ? (JSON.parse(row.aliases) as string[]) : []),
    ];
    const theirs = distinctiveWords(names);
    const shared = [...mine].filter((w) => theirs.has(w));
    const near = namesAreNear(mine, theirs);
    if (!(near || (shared.length > 0 && row.shared > 0))) {
      return [];
    }
    const why = [
      near
        ? `names near (${shared.join(", ")})`
        : `shares "${shared.join(", ")}"`,
      row.shared > 0
        ? `in ${row.shared} of the same event${row.shared === 1 ? "" : "s"}`
        : null,
    ]
      .filter(Boolean)
      .join("; ");
    return [
      {
        candidate: {
          id: row.id,
          name: row.name,
          type: row.type,
          qid: row.qid,
          description: row.description,
          why,
        },
        rank: (near ? 2 : 0) + shared.length + Math.min(row.shared, 3),
      },
    ];
  });
  return found
    .toSorted((a, b) => b.rank - a.rank)
    .slice(0, MAX_CANDIDATES)
    .map((f) => f.candidate);
};
