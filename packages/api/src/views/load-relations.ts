import { relation, relationClaim } from "@world-ledger/db/schema/ledger";
import { and, eq, inArray, or } from "drizzle-orm";

import { loadClaims } from "./load-claims";
import { loadEntities } from "./load-entities";
import { relationRecord } from "./rows";
import { addNew, fresh, inList } from "./state";
import type { ViewState } from "./state";

/**
 * Relations by ID, touching some entities, or among some entities (both ends in the set), with
 * both parties and the claims whose labels give each its standing.
 */
export const loadRelations = async (
  state: ViewState,
  by: {
    ids?: Iterable<string>;
    touching?: Iterable<string>;
    among?: readonly string[];
  }
): Promise<void> => {
  const ids = [...(by.ids ?? [])];
  const touching = fresh(state, "relationsOfEntity", by.touching ?? []);
  const among = by.among ?? [];
  const where = [
    ...(ids.length > 0 ? [inArray(relation.id, inList(ids))] : []),
    ...(touching.length > 0
      ? [
          inArray(relation.subjectId, inList(touching)),
          inArray(relation.objectId, inList(touching)),
        ]
      : []),
    ...(among.length > 1
      ? [
          and(
            inArray(relation.subjectId, inList(among)),
            inArray(relation.objectId, inList(among))
          ),
        ]
      : []),
  ];
  if (where.length === 0) {
    return;
  }
  const rows = await state.db
    .select()
    .from(relation)
    .where(and(or(...where), eq(relation.visibility, "visible")));
  const fresher = fresh(
    state,
    "relations",
    rows.map((r) => r.id)
  );
  const added = rows.filter((r) => fresher.includes(r.id));
  addNew(state.records.relations, added.map(relationRecord), (r) => r.id);
  await loadEntities(
    state,
    added.flatMap((r) => [r.subjectId, r.objectId])
  );
  const claims = fresh(state, "relationClaims", fresher);
  if (claims.length === 0) {
    return;
  }
  const backing = await state.db
    .select()
    .from(relationClaim)
    .where(inArray(relationClaim.relationId, inList(claims)));
  addNew(
    state.records.relationClaims,
    backing,
    (r) => `${r.relationId}|${r.claimId}`
  );
  // A relation's standing comes from its claims' labels.
  await loadClaims(state, { ids: backing.map((r) => r.claimId) });
};
