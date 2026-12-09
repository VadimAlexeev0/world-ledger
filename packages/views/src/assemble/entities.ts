import { entityLine } from "@world-ledger/domain/entity-kinds";

import { standingOf } from "../standing";
import { tilesOf } from "../tiles";
import type { BlockView, TrackRecord } from "../views/blocks";
import type { EntityView } from "../views/entity";
import { timelineEntry } from "./blocks";
import { claimGist, emptyCounts, entityChip, sentenceView } from "./claims";
import { hasPage, storyTitle, unique } from "./ledger-index";
import type { LedgerIndex } from "./ledger-index";
import { relationsOf } from "./relations";
import { storyUpdatedAt } from "./stories";

// Parties that make claims get a track record; places and instruments do not.
const CLAIMANT_TYPES = new Set([
  "state",
  "organization",
  "armed_group",
  "person",
]);
const EXAMPLES_PER_STANDING = 5;

/** How an entity's own claims fared: counted by standing, with the newest claims behind each. */
export const trackRecordOf = (
  ix: LedgerIndex,
  entityId: string
): TrackRecord | null => {
  const entity = ix.entities.get(entityId);
  if (!(entity && CLAIMANT_TYPES.has(entity.type))) {
    return null;
  }
  const claimIds = new Set(
    ix.records.assertions
      .filter((a) => a.actorEntityId === entityId && a.stance === "asserts")
      .map((a) => a.claimId)
  );
  const claims = [...claimIds]
    .flatMap((id) => {
      const claim = ix.claims.get(id);
      return claim ? [claim] : [];
    })
    .toSorted((a, b) => b.createdAt - a.createdAt);
  if (claims.length === 0) {
    return null;
  }
  const counts = emptyCounts();
  const examples: TrackRecord["examples"] = {
    established: [],
    one_bloc: [],
    disputed: [],
    uncorroborated: [],
    doubtful: [],
    unjudged: [],
  };
  for (const claim of claims) {
    const standing = standingOf(claim.label);
    counts[standing] += 1;
    if (examples[standing].length < EXAMPLES_PER_STANDING) {
      examples[standing].push(claimGist(ix, claim));
    }
  }
  return { total: claims.length, counts, examples };
};

// An entity's part in a story is the most active part it plays in any of the story's events.
const ROLE_RANK: readonly string[] = [
  "actor",
  "target",
  "affected",
  "location",
  "mentioned",
];
const rankOf = (role: string) => {
  const rank = ROLE_RANK.indexOf(role);
  return rank === -1 ? ROLE_RANK.length : rank;
};

const storiesOf = (
  ix: LedgerIndex,
  entityId: string
): EntityView["stories"] => {
  const roles = new Map<string, string>();
  for (const role of ix.rolesByEntity.get(entityId) ?? []) {
    const storyId = ix.events.get(role.eventId)?.storyId;
    const known = storyId ? roles.get(storyId) : undefined;
    if (storyId && (known === undefined || rankOf(role.role) < rankOf(known))) {
      roles.set(storyId, role.role);
    }
  }
  return [...roles]
    .flatMap(([storyId, role]) => {
      const title = storyTitle(ix, storyId);
      const updatedAt = storyUpdatedAt(ix, storyId);
      return title && hasPage(ix, storyId)
        ? [{ id: storyId, title, role, updatedAt }]
        : [];
    })
    .toSorted((a, b) => b.updatedAt - a.updatedAt);
};

export const entityView = (ix: LedgerIndex, id: string): EntityView | null => {
  const entity = ix.entities.get(id);
  if (!entity) {
    return null;
  }
  const relations = relationsOf(ix, id);
  const neighbours = unique(
    relations.flatMap((r) => [r.subject, r.object]),
    (e) => e.id
  );
  const timeline = unique(ix.rolesByEntity.get(id) ?? [], (r) => r.eventId)
    .flatMap((role) => {
      const event = ix.events.get(role.eventId);
      const title = event ? storyTitle(ix, event.storyId) : null;
      return event && title && hasPage(ix, event.storyId)
        ? [{ ...timelineEntry(ix, event), storyTitle: title }]
        : [];
    })
    .toSorted((a, b) => b.when.at - a.when.at);
  const stories = storiesOf(ix, id);
  const trackRecord = trackRecordOf(ix, id);
  // Relations, in the news, track record and timeline (product.md §3.4).
  const blocks: BlockView[] = [];
  if (relations.length > 0) {
    blocks.push({
      kind: "actors",
      caption: "Relations",
      size: null,
      center: id,
      nodes: neighbours,
      edges: relations,
    });
  }
  blocks.push({ kind: "news", caption: "In the news", stories });
  if (trackRecord) {
    blocks.push({
      kind: "record",
      caption: "Track record",
      name: entity.name,
      record: trackRecord,
    });
  }
  if (timeline.length > 0) {
    blocks.push({
      kind: "timeline",
      caption: "Timeline",
      size: null,
      entries: timeline.toReversed(),
    });
  }
  return {
    ...entityChip(entity),
    qid: entity.qid,
    description: entity.description,
    wikidataDescription: entity.wikidataDescription,
    line: entityLine(entity),
    coords: entity.coords,
    profile:
      ix.entityEditions.get(id)?.profile.map((s) => sentenceView(ix, s)) ?? [],
    stories,
    relations,
    timeline,
    trackRecord,
    blocks,
    glance: tilesOf(blocks),
  };
};
