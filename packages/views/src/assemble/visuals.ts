import { quotesOnlyATerm } from "@world-ledger/domain/quotation";

import type { Block } from "../contract";
import type { ClaimRecord } from "../records";
import type { RelationView } from "../views/base";
import type { BlockOf } from "../views/blocks";
import {
  centralStanding,
  chipOf,
  claimStanding,
  entityChip,
  evidenceOf,
} from "./claims";
import { groupBy } from "./ledger-index";
import type { LedgerIndex } from "./ledger-index";
import { relationViews } from "./relations";
import { seriesPoints } from "./series";

// The visual blocks: what code computes for each item an editor chose by ID.

/** Who reports a set of claims, outlet by outlet, and which blocs say nothing. */
export const sourcesBlock = (
  ix: LedgerIndex,
  claims: readonly ClaimRecord[]
): BlockOf<"sources"> => {
  const used = claims.flatMap((c) => ix.assertionsByClaim.get(c.id) ?? []);
  const outlets = [...groupBy(used, (a) => a.sourceId)].flatMap(
    ([id, list]) => {
      const source = ix.sources.get(id);
      return source
        ? [
            {
              source: chipOf(source),
              documents: new Set(list.map((a) => a.documentId)).size,
              claims: new Set(list.map((a) => a.claimId)).size,
            },
          ]
        : [];
    }
  );
  const heard = new Set(outlets.map((o) => o.source.bloc));
  return {
    kind: "sources",
    outlets: outlets.toSorted((a, b) => b.claims - a.claims),
    silentBlocs: [...new Set(ix.records.sources.map((s) => s.bloc))].filter(
      (b) => !heard.has(b)
    ),
  };
};

export const seriesBlock = (
  ix: LedgerIndex,
  block: Extract<Block, { kind: "figures_over_time" }>
): BlockOf<"figures_over_time"> => ({
  kind: block.kind,
  caption: block.caption,
  size: block.size ?? null,
  measure: block.measure,
  series: block.series.map((series) => ({
    name: series.name,
    partyId: series.partyId,
    points: seriesPoints(ix, series.claimIds),
  })),
});

export const quotesBlock = (
  ix: LedgerIndex,
  block: Extract<Block, { kind: "quotes" }>
): BlockOf<"quotes"> => ({
  kind: block.kind,
  caption: block.caption,
  size: block.size ?? null,
  quotes: block.assertionIds.flatMap((id) => {
    const assertion = ix.assertions.get(id);
    const evidence = assertion ? evidenceOf(ix, assertion) : null;
    const event = assertion
      ? ix.events.get(ix.claims.get(assertion.claimId)?.eventId ?? "")
      : undefined;
    // A sentence quoting its speaker only by a term is reporting, not a quote (writing.md §3);
    // editions written before code refused it still name such sentences.
    if (
      !(assertion && evidence && event) ||
      quotesOnlyATerm(evidence.translation ?? evidence.quote)
    ) {
      return [];
    }
    return [
      {
        ...evidence,
        claimId: assertion.claimId,
        storyId: event.storyId,
        eventId: event.id,
        standing: claimStanding(ix, assertion.claimId),
      },
    ];
  }),
});

export const mapBlock = (
  ix: LedgerIndex,
  block: Extract<Block, { kind: "map" }>
): BlockOf<"map"> => ({
  kind: block.kind,
  caption: block.caption,
  size: block.size ?? null,
  places: block.places.flatMap((place) => {
    const entity = ix.entities.get(place.entityId);
    if (!entity?.coords) {
      return [];
    }
    const placeClaims = place.eventIds.flatMap(
      (id) => ix.claimsByEvent.get(id) ?? []
    );
    return [
      {
        entityId: entity.id,
        label: place.label,
        coords: entity.coords,
        eventIds: place.eventIds,
        standing: centralStanding(placeClaims),
      },
    ];
  }),
});

/**
 * The faces a web of actors keeps: those a line touches. A face with nothing between it and the
 * others says nothing (design.md §7), so it is left to the stories and the claims.
 */
export const joinedOnly = (
  ids: readonly string[],
  edges: readonly RelationView[]
): string[] => {
  const touched = new Set(edges.flatMap((e) => [e.subject.id, e.object.id]));
  return ids.filter((id) => touched.has(id));
};

export const actorsBlock = (
  ix: LedgerIndex,
  block: Extract<Block, { kind: "actors" }>
): BlockOf<"actors"> => {
  const ids = new Set(block.entityIds);
  const listed = new Set(block.relationIds);
  const edges = relationViews(
    ix,
    (r) => listed.has(r.id) || (ids.has(r.subjectId) && ids.has(r.objectId))
  );
  return {
    kind: block.kind,
    caption: block.caption,
    size: block.size ?? null,
    center: null,
    nodes: joinedOnly(block.entityIds, edges).flatMap((id) => {
      const entity = ix.entities.get(id);
      return entity ? [entityChip(entity)] : [];
    }),
    edges,
  };
};
