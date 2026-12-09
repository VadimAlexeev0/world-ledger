import { sourceTies, wikidataTies } from "@world-ledger/domain/reference-ties";
import type {
  ReferenceTie,
  TieEntity,
} from "@world-ledger/domain/reference-ties";

import type { LedgerRecords, RelationRecord } from "../records";

// Reference ties join the relations a page draws (architecture.md §6, owner 8 Dec 2026): derived
// from the loaded entities' Wikidata facts and the source list, never stored, never a claim. A tie
// a claim already states keeps its claims, and takes its end from Wikidata when the claims give
// none.

const SYMMETRIC = new Set([
  "allied_with",
  "at_war_with",
  "negotiates_with",
  "opposes",
]);

const tieKey = (subject: string, type: string, object: string): string =>
  SYMMETRIC.has(type)
    ? [type, ...[subject, object].toSorted()].join("|")
    : `${subject}|${type}|${object}`;

// IDs and types hold underscores, so a reference tie's ID joins its parts with "~", and a peek can
// read its two entities back from it.
const SEPARATOR = "~";
const PREFIX = `ref${SEPARATOR}`;

/** The two entities a reference tie's ID joins, or null for any other ID. */
export const referenceEnds = (
  id: string
): { subjectId: string; objectId: string } | null => {
  const [prefix, subjectId, , objectId, ...rest] = id.split(SEPARATOR);
  return `${prefix}${SEPARATOR}` === PREFIX &&
    subjectId &&
    objectId &&
    rest.length === 0
    ? { subjectId, objectId }
    : null;
};

const recordOf = (tie: ReferenceTie): RelationRecord => ({
  id: [`ref`, tie.subjectId, tie.type, tie.objectId].join(SEPARATOR),
  subjectId: tie.subjectId,
  type: tie.type,
  objectId: tie.objectId,
  validFrom: tie.validFrom,
  validTo: tie.validTo,
  proposedReason: null,
  reference: { basis: tie.basis, factId: tie.factId },
});

/** The records' relations, with the reference ties among their entities. */
export const withReferenceTies = (records: LedgerRecords): RelationRecord[] => {
  const entities: TieEntity[] = records.entities.map((e) => ({
    id: e.id,
    type: e.type,
    name: e.name,
    qid: e.qid,
    country: e.country,
    facts: e.facts ?? [],
    died: e.died ?? null,
  }));
  const ties = new Map<string, ReferenceTie>();
  for (const tie of [
    ...sourceTies(
      records.sources.map((s) => ({
        name: s.name,
        kind: s.kind,
        country: s.country ?? null,
      })),
      entities
    ),
    ...wikidataTies(entities),
  ]) {
    const key = tieKey(tie.subjectId, tie.type, tie.objectId);
    if (!ties.has(key)) {
      ties.set(key, tie);
    }
  }
  const claimed = records.relations.map((r) => {
    const key = tieKey(r.subjectId, r.type, r.objectId);
    const tie = ties.get(key);
    ties.delete(key);
    return tie?.validTo && !r.validTo
      ? { ...r, validTo: tie.validTo, endedBy: tie.factId }
      : r;
  });
  return [...claimed, ...[...ties.values()].map(recordOf)];
};
