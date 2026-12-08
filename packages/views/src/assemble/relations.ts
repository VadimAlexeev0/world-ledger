import type { TimePrecision } from "@world-ledger/domain/vocabulary";

import { dateBound } from "../format";
import type { RelationRecord } from "../records";
import { combineStandings } from "../standing";
import type { Standing } from "../standing";
import type { RelationView } from "../views/base";
import { claimStanding, entityChip } from "./claims";
import type { LedgerIndex } from "./ledger-index";

// Relations take their standing from their claims by rule (architecture.md §6): a relation a cited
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

// A tie last stated longer ago than this, with no end given, reads as past: Gadi Eisenkot "holds
// office in" the IDF on a claim about his command in 2008 (owner, 8 Dec 2026: "nothing old reads
// as current").
const STALE_MS = 365 * 24 * 60 * 60 * 1000;

const partialDate = (at: number, precision: TimePrecision | null): string => {
  const iso = new Date(at).toISOString();
  if (precision === "year") {
    return iso.slice(0, 4);
  }
  return precision === "month" ? iso.slice(0, 7) : iso.slice(0, 10);
};

/** The latest time the claims place themselves at, as a partial date. */
const latestTime = (
  ix: LedgerIndex,
  claimIds: readonly string[]
): string | null => {
  let latest: { at: number; precision: TimePrecision | null } | null = null;
  for (const id of claimIds) {
    const claim = ix.claims.get(id);
    if (
      claim &&
      claim.timeStart !== null &&
      (!latest || claim.timeStart > latest.at)
    ) {
      latest = { at: claim.timeStart, precision: claim.timePrecision };
    }
  }
  return latest ? partialDate(latest.at, latest.precision) : null;
};

/** Whether a tie is over by `now`: it ended, or nothing has stated it for a year. */
export const isPast = (
  validTo: string | null,
  lastStated: string | null,
  now: number
): boolean => {
  const end = dateBound(validTo, "end");
  if (end !== null) {
    return end < now;
  }
  const stated = dateBound(lastStated, "end");
  return stated !== null && stated < now - STALE_MS;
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
  const lastStated = latestTime(
    ix,
    backing.map((c) => c.claimId)
  );
  return {
    id: relation.id,
    subject: entityChip(subject),
    type: relation.type,
    object: entityChip(object),
    validFrom: relation.validFrom,
    validTo: relation.validTo,
    standing: relation.reference
      ? "unjudged"
      : relationStanding(
          backing.map((c) => claimStanding(ix, c.claimId)),
          disputing.length > 0
        ),
    claimIds: backing.map((c) => c.claimId),
    disputedBy: disputing.map((c) => c.claimId),
    proposed: relation.proposedReason !== null,
    basis: relation.reference?.basis ?? "claims",
    factId: relation.reference?.factId ?? relation.endedBy ?? null,
    lastStated,
    past: isPast(relation.validTo, lastStated, ix.now),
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

// A reference tie of where something is belongs to the page of what is located: on a state's page
// it would list every party, paper and office in it (design.md §7.3).
const ownTie = (r: RelationRecord, entityId: string): boolean =>
  !(r.reference && r.type === "located_in" && r.objectId === entityId);

/** An entity's own relations. */
export const relationsOf = (
  ix: LedgerIndex,
  entityId: string
): RelationView[] =>
  (ix.relationsByEntity.get(entityId) ?? []).flatMap((r) => {
    const view = ownTie(r, entityId) ? relationView(ix, r) : null;
    return view ? [view] : [];
  });
