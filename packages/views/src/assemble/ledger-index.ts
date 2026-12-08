import type {
  Editorial,
  EntityEditorial,
  StoryEditorial,
  TopicEditorial,
} from "../contract";
import type {
  AssertionRecord,
  ClaimRecord,
  ClaimRelationRecord,
  DocumentRecord,
  EntityRecord,
  EventRecord,
  LedgerRecords,
  RelationClaimRecord,
  RelationRecord,
  RoleRecord,
  SourceRecord,
  StoryRecord,
  TopicRecord,
} from "../records";
import { withReferenceTies } from "./reference";

// The records one view reads, indexed once so every part of the assembly looks things up in
// constant time. The assembler never reaches past what it was given: a record the loader left out
// is a record the view does not show.

/** Adds a value to the list kept under a key. */
export const appendTo = <K, V>(map: Map<K, V[]>, key: K, value: V): void => {
  const list = map.get(key);
  if (list) {
    list.push(value);
  } else {
    map.set(key, [value]);
  }
};

export const groupBy = <T, K>(
  items: readonly T[],
  key: (item: T) => K
): Map<K, T[]> => {
  const map = new Map<K, T[]>();
  for (const item of items) {
    appendTo(map, key(item), item);
  }
  return map;
};

export const unique = <T>(
  items: readonly T[],
  key: (item: T) => string
): T[] => [...new Map(items.map((item) => [key(item), item])).values()];

const byId = <T extends { id: string }>(items: readonly T[]) =>
  new Map(items.map((item) => [item.id, item]));

export interface Rival {
  claimId: string;
  kind: ClaimRelationRecord["kind"];
}

export interface LedgerIndex {
  now: number;
  records: LedgerRecords;
  topics: Map<string, TopicRecord>;
  storyRecords: Map<string, StoryRecord>;
  // Current editions. A story without one still has a page: its working title, events and claims.
  stories: Map<string, StoryEditorial>;
  entityEditions: Map<string, EntityEditorial>;
  topicEditions: Map<string, TopicEditorial>;
  events: Map<string, EventRecord>;
  claims: Map<string, ClaimRecord>;
  assertions: Map<string, AssertionRecord>;
  sources: Map<string, SourceRecord>;
  documents: Map<string, DocumentRecord>;
  entities: Map<string, EntityRecord>;
  relations: Map<string, RelationRecord>;
  assertionsByClaim: Map<string, AssertionRecord[]>;
  claimsByEvent: Map<string, ClaimRecord[]>;
  eventsByStory: Map<string, EventRecord[]>;
  rolesByEntity: Map<string, RoleRecord[]>;
  rolesByEvent: Map<string, RoleRecord[]>;
  rivalsByClaim: Map<string, Rival[]>;
  claimsOfRelation: Map<string, RelationClaimRecord[]>;
  relationsByEntity: Map<string, RelationRecord[]>;
}

const byKey = <T>(items: readonly T[], key: (item: T) => string): T[] =>
  items.toSorted((a, b) => {
    const ka = key(a);
    const kb = key(b);
    if (ka === kb) {
      return 0;
    }
    return ka < kb ? -1 : 1;
  });

const idOf = (item: { id: string }) => item.id;

/**
 * The records in a fixed order, by ID (time-sortable for ledger records), so a view never depends
 * on the order a loader happened to read them in.
 */
const ordered = (records: LedgerRecords): LedgerRecords => ({
  capturedAt: records.capturedAt,
  topics: byKey(records.topics, idOf),
  stories: byKey(records.stories, idOf),
  storyLinks: byKey(
    records.storyLinks,
    (l) => `${l.fromStoryId}|${l.toStoryId}|${l.type}`
  ),
  events: byKey(records.events, idOf),
  claims: byKey(records.claims, idOf),
  assertions: byKey(records.assertions, idOf),
  claimRelations: byKey(
    records.claimRelations,
    (r) => `${r.claimId}|${r.otherClaimId}`
  ),
  sources: byKey(records.sources, idOf),
  documents: byKey(records.documents, idOf),
  entities: byKey(records.entities, idOf),
  roles: byKey(records.roles, (r) => `${r.eventId}|${r.entityId}|${r.role}`),
  eventLinks: byKey(
    records.eventLinks,
    (l) => `${l.fromEventId}|${l.toEventId}|${l.type}`
  ),
  relations: byKey(records.relations, idOf),
  relationClaims: byKey(
    records.relationClaims,
    (r) => `${r.relationId}|${r.claimId}`
  ),
  updates: byKey(records.updates, idOf),
});

export const indexLedger = (
  given: LedgerRecords,
  editorial: Editorial
): LedgerIndex => {
  const sorted = ordered(given);
  const records = { ...sorted, relations: withReferenceTies(sorted) };
  const rivalsByClaim = new Map<string, Rival[]>();
  for (const r of records.claimRelations) {
    appendTo(rivalsByClaim, r.claimId, {
      claimId: r.otherClaimId,
      kind: r.kind,
    });
    appendTo(rivalsByClaim, r.otherClaimId, {
      claimId: r.claimId,
      kind: r.kind,
    });
  }
  const relationsByEntity = new Map<string, RelationRecord[]>();
  for (const r of records.relations) {
    for (const id of new Set([r.subjectId, r.objectId])) {
      appendTo(relationsByEntity, id, r);
    }
  }
  return {
    now: records.capturedAt,
    records,
    topics: byId(records.topics),
    storyRecords: byId(records.stories),
    stories: byId(editorial.stories),
    entityEditions: byId(editorial.entities),
    topicEditions: byId(editorial.topics),
    events: byId(records.events),
    claims: byId(records.claims),
    assertions: byId(records.assertions),
    sources: byId(records.sources),
    documents: byId(records.documents),
    entities: byId(records.entities),
    relations: byId(records.relations),
    assertionsByClaim: groupBy(records.assertions, (a) => a.claimId),
    claimsByEvent: groupBy(records.claims, (c) => c.eventId),
    eventsByStory: groupBy(records.events, (e) => e.storyId),
    rolesByEntity: groupBy(records.roles, (r) => r.entityId),
    rolesByEvent: groupBy(records.roles, (r) => r.eventId),
    rivalsByClaim,
    claimsOfRelation: groupBy(records.relationClaims, (r) => r.relationId),
    relationsByEntity,
  };
};

/** A story's title: its editor's, or the working title before its first edition. */
export const storyTitle = (ix: LedgerIndex, id: string): string | null =>
  ix.stories.get(id)?.title ?? ix.storyRecords.get(id)?.title ?? null;

/**
 * Whether the view holds a story to link to: every visible story has a page, written up or not.
 * A story merged away or hidden is not loaded, so it has none.
 */
export const hasPage = (ix: LedgerIndex, id: string): boolean =>
  ix.stories.has(id) || ix.storyRecords.has(id);

/** Every story the view holds, edited or still on its working title. */
export const storyIdsOf = (ix: LedgerIndex): string[] => [
  ...new Set([...ix.stories.keys(), ...ix.storyRecords.keys()]),
];
