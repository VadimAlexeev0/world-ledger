import type { Database } from "@world-ledger/db";
import type { sentenceRefs } from "@world-ledger/views/refs";
import { actorSets, emptyRefs, storyRefs } from "@world-ledger/views/refs";
import type { StoryView } from "@world-ledger/views/views/story";

import {
  loadAssertionsById,
  loadClaimsInFull,
  loadEvents,
} from "./load-claims";
import { loadEntities, loadRoles } from "./load-entities";
import { loadRelations } from "./load-relations";
import { loadSources, loadStories, loadStoryLinks } from "./load-stories";
import { readerOf, viewState } from "./state";
import type { ViewState } from "./state";

/**
 * Everything drawing some stories' cards or pages takes: their editions, events, claims with their
 * evidence, and whatever the editions name (entities, quotes, relations among their actors).
 */
// Parties, not places or instruments, make up a story's web; places make its map.
const PARTY_TYPES = new Set(["state", "organization", "armed_group", "person"]);
const ACTING_ROLES = new Set(["actor", "target"]);

/**
 * What the record can draw for some events beyond what their editions name (design.md §6): their
 * parties and places, and the ties among the parties, for the map and web code adds.
 */
const loadDrawable = async (
  state: ViewState,
  eventIds: readonly string[]
): Promise<void> => {
  await loadRoles(state, { eventIds });
  const wanted = new Set(eventIds);
  const roles = state.records.roles.filter(
    (r) =>
      wanted.has(r.eventId) &&
      (ACTING_ROLES.has(r.role) || r.role === "location")
  );
  const places = state.records.events.flatMap((e) =>
    wanted.has(e.id) && e.placeEntityId ? [e.placeEntityId] : []
  );
  await loadEntities(state, [...roles.map((r) => r.entityId), ...places]);
  const types = new Map(state.records.entities.map((e) => [e.id, e.type]));
  const parties = roles.flatMap((r) =>
    ACTING_ROLES.has(r.role) && PARTY_TYPES.has(types.get(r.entityId) ?? "")
      ? [r.entityId]
      : []
  );
  await loadRelations(state, { among: [...new Set(parties)] });
};

export const loadStoriesToDraw = async (
  state: ViewState,
  storyIds: readonly string[],
  { extraClaims = [] as readonly string[] } = {}
): Promise<void> => {
  await loadSources(state);
  await loadStories(state, storyIds, { editions: true });
  const editions = state.editorial.stories.filter((s) =>
    storyIds.includes(s.id)
  );
  const refs = emptyRefs();
  for (const edition of editions) {
    storyRefs(edition, refs);
  }
  await loadEvents(state, { storyIds, ids: refs.events });
  const eventIds = state.records.events.map((e) => e.id);
  await loadClaimsInFull(state, {
    eventIds,
    ids: [...refs.claims, ...extraClaims],
  });
  await loadAssertionsById(state, refs.assertions);
  await loadDrawable(state, eventIds);
  await loadEntities(state, refs.entities);
  await loadStories(state, refs.stories);
  await Promise.all([
    ...editions
      .flatMap(actorSets)
      .map((among) => loadRelations(state, { among })),
    loadRelations(state, { ids: refs.relations }),
  ]);
};

/**
 * A story's page: its edition, every event and claim, and the stories it links to. The owner's
 * page loads while the story is hidden.
 */
export const loadStoryView = async (
  db: Database,
  id: string,
  { now = Date.now(), owner = false } = {}
): Promise<StoryView | null> => {
  const state = viewState(db, now, owner ? [id] : []);
  await loadStoriesToDraw(state, [id]);
  await loadStoryLinks(state, [id]);
  return readerOf(state).story(id);
};

/** What some sentences cite and link to, loaded so they draw with marks and links. */
export const loadSentenceRefs = async (
  state: ViewState,
  refs: ReturnType<typeof sentenceRefs>
): Promise<void> => {
  await loadClaimsInFull(state, { ids: refs.claims });
  await loadEvents(state, { ids: refs.events });
  await loadEntities(state, refs.entities);
  await loadStories(state, refs.stories);
};
