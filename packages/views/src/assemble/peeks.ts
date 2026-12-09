import { entityLine } from "@world-ledger/domain/entity-kinds";

import type { ClaimView } from "../views/base";
import type { Peek, PeekTarget } from "../views/peek";
import { claimById, entityChip } from "./claims";
import { hasPage, storyTitle } from "./ledger-index";
import type { LedgerIndex } from "./ledger-index";
import { relationsOf, relationView } from "./relations";
import { eventSection, storyGist } from "./stories";

const PEEK_RELATIONS = 3;

const claimsById = (ix: LedgerIndex, ids: readonly string[]): ClaimView[] =>
  ids.flatMap((id) => {
    const claim = claimById(ix, id);
    return claim ? [claim] : [];
  });

/** A small view of one record, for a preview in place (design.md §4.2). */
export const peekOf = (ix: LedgerIndex, target: PeekTarget): Peek | null => {
  if (target.type === "sentence") {
    return { type: "sentence", claims: claimsById(ix, target.claimIds) };
  }
  const { id } = target;
  switch (target.type) {
    case "entity": {
      const entity = ix.entities.get(id);
      if (!entity) {
        return null;
      }
      const stories = new Set(
        (ix.rolesByEntity.get(id) ?? []).flatMap((r) => {
          const storyId = ix.events.get(r.eventId)?.storyId;
          return storyId && hasPage(ix, storyId) ? [storyId] : [];
        })
      );
      return {
        type: "entity",
        entity: entityChip(entity),
        line: entityLine(entity),
        stories: stories.size,
        relations: relationsOf(ix, id).slice(0, PEEK_RELATIONS),
      };
    }
    case "story": {
      const story = storyGist(ix, id);
      return story ? { type: "story", story } : null;
    }
    case "event": {
      const event = ix.events.get(id);
      return event
        ? {
            type: "event",
            section: eventSection(ix, event),
            storyTitle: storyTitle(ix, event.storyId) ?? "",
          }
        : null;
    }
    case "claim": {
      const claim = claimById(ix, id);
      return claim ? { type: "claim", claim } : null;
    }
    default: {
      const record = ix.relations.get(id);
      const relation = record ? relationView(ix, record) : null;
      return relation
        ? {
            type: "relation",
            relation,
            backing: claimsById(ix, relation.claimIds),
            disputing: claimsById(ix, relation.disputedBy),
          }
        : null;
    }
  }
};
