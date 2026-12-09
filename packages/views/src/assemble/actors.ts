import type { BlockOf } from "../views/blocks";
import { entityChip } from "./claims";
import type { LedgerIndex } from "./ledger-index";
import { relationViews } from "./relations";
import { joinedOnly } from "./visuals";

// The parties that recur across stories and the ties among them: a topic's key actors
// (product.md §3.5), and a story's own when its editor drew none (design.md §6).

const KEY_ACTORS = 8;
const MIN_ACTORS = 2;
// Fewer ties than this make a sentence, not a web.
const MIN_TIES = 2;
// Parties, not places or instruments, make up a topic's cast.
const PARTY_TYPES = new Set(["state", "organization", "armed_group", "person"]);
const ACTING_ROLES = new Set(["actor", "target"]);

/** The parties that recur across a topic's stories, and the relations among them. */
export const keyActorsOf = (
  ix: LedgerIndex,
  storyIds: readonly string[],
  {
    reference = false,
    minActors = MIN_ACTORS,
  }: { reference?: boolean; minActors?: number } = {}
): BlockOf<"actors"> | null => {
  const inStories = new Set(storyIds);
  const reach = new Map<string, { stories: Set<string>; events: number }>();
  for (const role of ix.records.roles) {
    const storyId = ix.events.get(role.eventId)?.storyId;
    const entity = ix.entities.get(role.entityId);
    if (
      storyId &&
      inStories.has(storyId) &&
      entity &&
      PARTY_TYPES.has(entity.type) &&
      ACTING_ROLES.has(role.role)
    ) {
      const seen = reach.get(entity.id) ?? { stories: new Set(), events: 0 };
      seen.stories.add(storyId);
      seen.events += 1;
      reach.set(entity.id, seen);
    }
  }
  const ranked = [...reach]
    .toSorted(
      ([, a], [, b]) => b.stories.size - a.stories.size || b.events - a.events
    )
    .slice(0, KEY_ACTORS)
    .map(([id]) => id);
  const cast = new Set(ranked);
  // The topic's own ties, as its reporting states them: a tie from reference data ("the Israel
  // Defense Forces in Israel") tells a reader of the topic nothing (design.md §5.2). A story may
  // ask for reference ties of who is whose, never of where a party sits.
  const edges = relationViews(
    ix,
    (r) =>
      (!r.reference || (reference && r.type !== "located_in")) &&
      cast.has(r.subjectId) &&
      cast.has(r.objectId)
  );
  // A web needs lines: parties no relation joins are left to the stories, and one line is a
  // sentence, not a web.
  const joined = joinedOnly(ranked, edges);
  if (joined.length < minActors || edges.length < MIN_TIES) {
    return null;
  }
  return {
    kind: "actors",
    caption: "Key actors",
    size: null,
    center: null,
    nodes: joined.flatMap((id) => {
      const entity = ix.entities.get(id);
      return entity ? [entityChip(entity)] : [];
    }),
    edges,
  };
};
