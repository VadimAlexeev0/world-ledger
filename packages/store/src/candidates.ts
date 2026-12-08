import type {
  CandidateRelation,
  CandidateStory,
  Candidates,
  ReaderDocument,
  RosterEntity,
} from "@world-ledger/agents/reader/ports";
import { wikidataMatches } from "@world-ledger/agents/wikidata/search";
import type { Wikidata } from "@world-ledger/agents/wikidata/search";
import type { Database } from "@world-ledger/db";
import type { ResolvedRead } from "@world-ledger/domain/contracts/check-read";
import { identityKey } from "@world-ledger/domain/keys";
import type { EntityType } from "@world-ledger/domain/vocabulary";
import { sql } from "drizzle-orm";

import { ledgerClock } from "./clock";
import { describeEvents, entityNames, findEvents, probesOf } from "./events";
import { entitiesByKeys } from "./roster";
import { inList } from "./statements";
import { formatTime, ftsQuery } from "./text";

// What the ledger holds that a document may belong to (architecture.md §6, the read phase's
// "code checks and does"): events per occurrence, their stories, relations among the document's
// known entities, and ledger and Wikidata matches for the entities the roster lacked.

const MAX_STORIES = 10;
const STORY_HITS = 5;
const MAX_RELATIONS = 40;
const MAX_MATCHES = 5;
const NAME_HITS = 10;

interface StoryRow {
  id: string;
  title: string;
  changed: number;
  events: number;
}

/** Live stories with their event counts, in the order asked. */
export const loadStories = async (
  db: Database,
  ids: string[]
): Promise<CandidateStory[]> => {
  if (ids.length === 0) {
    return [];
  }
  const rows = await db.all<StoryRow>(sql`
    select s.id, s.title, coalesce(s.last_material_at, s.updated_at) as changed,
      (select count(*) from event e
        where e.story_id = s.id and e.merged_into is null and e.visibility != 'deleted') as events
    from story s
    where s.id in ${inList(ids)} and s.merged_into is null and s.visibility != 'deleted'`);
  const byId = new Map(rows.map((row) => [row.id, row]));
  return ids.flatMap((id) => {
    const row = byId.get(id);
    return row
      ? [
          {
            id: row.id,
            title: row.title,
            lastChange: formatTime(row.changed, "day"),
            events: row.events,
          },
        ]
      : [];
  });
};

/** Full-text matches of one kind, best first, each ID once. */
export const searchIds = async (
  db: Database,
  kind: string,
  query: string | null,
  limit: number
): Promise<string[]> => {
  if (!query) {
    return [];
  }
  const rows = await db.all<{ id: string }>(sql`
    select id from search where search match ${query} and kind = ${kind}
    order by rank limit ${limit * 2}`);
  return [...new Set(rows.map((row) => row.id))].slice(0, limit);
};

/** Relations the ledger holds among these entities. */
const relationsAmong = (
  db: Database,
  ids: string[]
): Promise<CandidateRelation[]> =>
  ids.length < 2
    ? Promise.resolve([])
    : db.all<CandidateRelation>(sql`
        select r.id, s.name as subject, r.type, o.name as object, r.label
        from relation r
        join entity s on s.id = r.subject_id
        join entity o on o.id = r.object_id
        where r.subject_id in ${inList(ids)} and r.object_id in ${inList(ids)}
          and r.merged_into is null and r.visibility != 'deleted'
        order by r.created_at
        limit ${MAX_RELATIONS}`);

interface EntityRow {
  id: string;
  name: string;
  type: EntityType;
  description: string | null;
}

const liveEntities = async (
  db: Database,
  ids: string[]
): Promise<Map<string, EntityRow>> => {
  if (ids.length === 0) {
    return new Map();
  }
  const rows = await db.all<EntityRow>(sql`
    select id, name, type, description from entity
    where id in ${inList(ids)} and merged_into is null and visibility != 'deleted'`);
  return new Map(rows.map((row) => [row.id, row]));
};

type ReadEntity = ResolvedRead["entities"][number];

/** Ledger entities each unrostered entity may be: by identity key of its name and surface, then by its name's words. */
export interface LedgerMatches {
  matches: RosterEntity[];
  // One exact match, by name and type, that already holds a QID: Wikidata has nothing to add.
  settled: boolean;
}

export const ledgerMatches = async (
  db: Database,
  entities: ReadEntity[]
): Promise<Record<string, LedgerMatches>> => {
  const keysOf = (e: ReadEntity) =>
    [
      [identityKey(e.name), e.name],
      [identityKey(e.surface), e.surface],
    ].filter(([key]) => key) as [string, string][];
  const [byKey, byWords] = await Promise.all([
    entitiesByKeys(db, [
      ...new Set(entities.flatMap((e) => keysOf(e).map(([key]) => key))),
    ]),
    Promise.all(
      entities.map((e) =>
        searchIds(db, "entity", ftsQuery(e.name, "all"), NAME_HITS)
      )
    ),
  ]);
  // Spellings differ ("Bab al-Mandab Strait", "Bab al-Mandeb"; "Badr Abdel Atty", "Badr
  // Abdelatty"), so an entity every word of whose name found nothing is also shown the entities of
  // its type that share any word: the reader decides whether one is the same thing.
  const byAnyWord = await Promise.all(
    entities.map((e, i) =>
      (byWords[i]?.length ?? 0) >= MAX_MATCHES
        ? Promise.resolve([])
        : searchIds(db, "entity", ftsQuery(e.name, "any"), NAME_HITS)
    )
  );
  const rows = await liveEntities(db, [
    ...new Set([...byWords.flat(), ...byAnyWord.flat()]),
  ]);
  return Object.fromEntries(
    entities.map((e, i) => {
      const found = new Map<string, RosterEntity>();
      const exact = new Map<string, string | null>();
      for (const [key, phrase] of keysOf(e)) {
        for (const row of byKey.filter((r) => r.key === key)) {
          if (row.type === e.type) {
            exact.set(row.id, row.qid);
          }
          const entry = found.get(row.id) ?? {
            id: row.id,
            name: row.name,
            type: row.type,
            description: row.description,
            matched: [],
          };
          if (!entry.matched.includes(phrase)) {
            entry.matched.push(phrase);
          }
          found.set(row.id, entry);
        }
      }
      for (const id of byWords[i] ?? []) {
        const row = rows.get(id);
        if (row && !found.has(id)) {
          found.set(id, { ...row, matched: [e.name] });
        }
      }
      for (const id of byAnyWord[i] ?? []) {
        const row = rows.get(id);
        if (row && row.type === e.type && !found.has(id)) {
          found.set(id, { ...row, matched: [e.name] });
        }
      }
      const [only] = [...exact.values()];
      return [
        e.key,
        {
          matches: [...found.values()].slice(0, MAX_MATCHES),
          settled: exact.size === 1 && Boolean(only),
        },
      ];
    })
  );
};

/** Everything the file phase is shown, read at one ledger clock. */
export const candidates = async (
  db: Database,
  wikidata: Wikidata,
  read: ResolvedRead,
  doc: ReaderDocument
): Promise<Candidates> => {
  // Read first: anything filed while the rest loads is newer than the clock, so the writer's
  // freshness check catches it.
  const clock = await ledgerClock(db);
  const refOf = new Map(read.entities.map((e) => [e.key, e.ref ?? null]));
  const refs = [...new Set([...refOf.values()].filter((id) => id !== null))];
  const probes = probesOf(read, (key) => refOf.get(key));
  const unrostered = read.entities.filter((e) => !e.ref);
  const storyText = [
    doc.title ?? "",
    ...read.occurrences.map((o) => o.headline),
  ].join(" ");
  // Wikidata is asked only about entities the ledger has not already settled (owner's call, 20
  // Oct): its requests are spaced a second apart, so each one skipped saves a second.
  const ledger = await ledgerMatches(db, unrostered);
  const unsettled = unrostered.filter((e) => !ledger[e.key]?.settled);
  const [picks, names, storyHits, relations, wikidataHits] = await Promise.all([
    findEvents(db, probes),
    entityNames(db, refs),
    searchIds(db, "story", ftsQuery(storyText, "any"), STORY_HITS),
    relationsAmong(db, refs),
    wikidataMatches(wikidata, unsettled, doc.language),
  ] as const);
  const events = await describeEvents(db, probes, picks, { names });
  const storyIds = [
    ...new Set([
      ...Object.values(events).flatMap((list) => list.map((e) => e.storyId)),
      ...storyHits,
    ]),
  ].slice(0, MAX_STORIES);
  return {
    events,
    stories: await loadStories(db, storyIds),
    relations,
    newEntities: Object.fromEntries(
      unrostered.map((e) => [
        e.key,
        {
          ledger: ledger[e.key]?.matches ?? [],
          wikidata: wikidataHits[e.key] ?? [],
        },
      ])
    ),
    clock,
  };
};
