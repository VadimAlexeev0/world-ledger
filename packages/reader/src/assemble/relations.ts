import type { RelationRecord } from "../records";
import { combineStandings } from "../standing";
import type { Standing } from "../standing";
import type { RelationView } from "../views/base";
import { claimStanding, entityChip } from "./claims";
import type { LedgerIndex } from "./ledger-index";

// Relations take their standing from their claims by rule (ARCHITECTURE.md §6): a relation a cited
// claim disputes is disputed; otherwise its best backing claim decides.

export const relationStanding = (
  backing: readonly Standing[],
  disputed: boolean
): Standing => {
  if (disputed) {
    return "disputed";
  }
  if (backing.includes("established")) {
    return "established";
  }
  if (backing.includes("one_bloc")) {
    return "one_bloc";
  }
  return combineStandings(backing);
};

export const relationView = (
  ix: LedgerIndex,
  relation: RelationRecord
): RelationView | null => {
  const subject = ix.entities.get(relation.subjectId);
  const object = ix.entities.get(relation.objectId);
  if (!(subject && object)) {
    return null;
  }
  const claims = (ix.claimsOfRelation.get(relation.id) ?? []).filter((c) =>
    ix.claims.has(c.claimId)
  );
  const backing = claims.filter((c) => c.stance === "backs");
  const disputing = claims.filter((c) => c.stance === "disputes");
  return {
    id: relation.id,
    subject: entityChip(subject),
    type: relation.type,
    object: entityChip(object),
    validFrom: relation.validFrom,
    validTo: relation.validTo,
    standing: relationStanding(
      backing.map((c) => claimStanding(ix, c.claimId)),
      disputing.length > 0
    ),
    claimIds: backing.map((c) => c.claimId),
    disputedBy: disputing.map((c) => c.claimId),
    proposed: relation.proposedReason !== null,
  };
};

/** The relations the view holds that pass `keep`, drawn as views. */
export const relationViews = (
  ix: LedgerIndex,
  keep: (r: RelationRecord) => boolean = () => true
): RelationView[] =>
  ix.records.relations.flatMap((r) => {
    const view = keep(r) ? relationView(ix, r) : null;
    return view ? [view] : [];
  });

/** An entity's own relations. */
export const relationsOf = (
  ix: LedgerIndex,
  entityId: string
): RelationView[] =>
  (ix.relationsByEntity.get(entityId) ?? []).flatMap((r) => {
    const view = relationView(ix, r);
    return view ? [view] : [];
  });
