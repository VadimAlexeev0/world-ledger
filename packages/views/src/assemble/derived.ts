import type { StoryTemplate } from "@world-ledger/domain/vocabulary";

import type { Block } from "../contract";
import type { BlockView } from "../views/blocks";
import { keyActorsOf } from "./actors";
import type { LedgerIndex } from "./ledger-index";
import { mapBlock } from "./visuals";

// What the record can draw that the editor did not choose (design.md §6, 9 Dec): on the first
// night live 53 of 55 stories opened on a timeline, most of two dates, while not one drew a map
// and seven drew their actors. Code computes these; the editor's own blocks come first.

const MAX_PLACES = 8;
// Stories where the place is the news: there one place is worth a locator map.
const PLACE_STORIES: ReadonlySet<StoryTemplate> = new Set<StoryTemplate>([
  "conflict",
  "disaster",
]);
const MIN_PLACES = 2;
// Two parties and their ties are a sentence the page already gives: on 9 Dec Israel and Lebanon
// alone filled a wide tile.
const MIN_WEB = 3;

/**
 * The places a story's events happened in, most eventful first. Only places: a country's dot in
 * its middle says nothing a country name does not, and the map already shades the countries.
 */
const storyPlaces = (
  ix: LedgerIndex,
  storyId: string
): Extract<Block, { kind: "map" }>["places"] => {
  const at = new Map<string, Set<string>>();
  const mark = (entityId: string | null, eventId: string) => {
    const entity = entityId ? ix.entities.get(entityId) : undefined;
    if (entity?.type === "place" && entity.coords) {
      const events = at.get(entity.id) ?? new Set<string>();
      events.add(eventId);
      at.set(entity.id, events);
    }
  };
  for (const event of ix.eventsByStory.get(storyId) ?? []) {
    // A date still to come has no place yet that the reader can look at.
    if (event.scheduled && event.timeStart > ix.now) {
      continue;
    }
    mark(event.placeEntityId, event.id);
    for (const role of ix.rolesByEvent.get(event.id) ?? []) {
      if (role.role === "location") {
        mark(role.entityId, event.id);
      }
    }
  }
  return [...at]
    .toSorted(([, a], [, b]) => b.size - a.size)
    .slice(0, MAX_PLACES)
    .flatMap(([id, events]) => {
      const entity = ix.entities.get(id);
      return entity?.coords
        ? [
            {
              entityId: id,
              label: entity.name,
              eventIds: [...events],
            },
          ]
        : [];
    });
};

const derivedMap = (
  ix: LedgerIndex,
  storyId: string,
  template: StoryTemplate | null
): BlockView | null => {
  const places = storyPlaces(ix, storyId);
  const enough =
    places.length >= MIN_PLACES ||
    (places.length > 0 && template !== null && PLACE_STORIES.has(template));
  if (!enough) {
    return null;
  }
  return mapBlock(ix, {
    kind: "map",
    caption:
      places.length === 1 ? "Where it happened" : "Where it is happening",
    places,
  });
};

/**
 * The visuals the record supports that the editor's blocks lack: a map of where the story
 * happened, and the web of its parties. Each kind the editor chose stays its own.
 */
export const derivedBlocks = (
  ix: LedgerIndex,
  storyId: string,
  template: StoryTemplate | null,
  chosen: readonly BlockView[]
): BlockView[] => {
  const has = new Set(chosen.map((b) => b.kind));
  const out: BlockView[] = [];
  if (!has.has("map")) {
    const map = derivedMap(ix, storyId, template);
    if (map) {
      out.push(map);
    }
  }
  if (!has.has("actors")) {
    // A story's own web may lean on reference data for who is whose ("Fathali holds office in
    // Iran"), where a topic's may not: within one story it says who speaks for whom.
    const actors = keyActorsOf(ix, [storyId], {
      reference: true,
      minActors: MIN_WEB,
    });
    if (actors) {
      out.push({ ...actors, caption: "Who is involved" });
    }
  }
  return out;
};
