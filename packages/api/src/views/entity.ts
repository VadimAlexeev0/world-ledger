import type { Database } from "@world-ledger/db";
import { sentenceRefs } from "@world-ledger/views/refs";
import type { EntityView, GraphView } from "@world-ledger/views/views/entity";
import { sql } from "drizzle-orm";
import { z } from "zod";

import {
  loadAssertions,
  loadClaims,
  loadClaimsAssertedBy,
  loadEvents,
} from "./load-claims";
import { loadEntities, loadRoles } from "./load-entities";
import { loadReferenceNeighbours } from "./load-reference";
import { loadRelations } from "./load-relations";
import { loadSources } from "./load-stories";
import { readerOf, viewState } from "./state";
import { loadSentenceRefs } from "./story";

/**
 * An entity's page: profile, relations, the stories and events it is in, its track record. The
 * owner's page loads while the entity is hidden.
 */
export const loadEntityView = async (
  db: Database,
  id: string,
  { now = Date.now(), owner = false } = {}
): Promise<EntityView | null> => {
  const state = viewState(db, now, owner ? [id] : []);
  await loadSources(state);
  await loadEntities(state, [id], { editions: true });
  if (!state.records.entities.some((e) => e.id === id)) {
    return null;
  }
  await loadRoles(state, { entityIds: [id] });
  const eventIds = state.records.roles.map((r) => r.eventId);
  await loadEvents(state, { ids: eventIds });
  // Each appearance shows how its event stands and how widely it is reported.
  await loadClaims(state, { eventIds });
  await loadAssertions(
    state,
    state.records.claims.map((c) => c.id)
  );
  await loadRelations(state, { touching: [id] });
  await loadReferenceNeighbours(state, [id]);
  await loadClaimsAssertedBy(state, id);
  const profile = state.editorial.entities.find((e) => e.id === id)?.profile;
  if (profile) {
    await loadSentenceRefs(state, sentenceRefs(profile));
  }
  return readerOf(state).entity(id);
};

/** The entity with the most relations: where the graph opens when no centre is asked for. */
export const loadBusiestEntity = async (
  db: Database
): Promise<string | null> => {
  const rows = await db.all(sql`
    select id from (
      select subject_id as id from relation where visibility = 'visible'
      union all
      select object_id as id from relation where visibility = 'visible'
    )
    group by id order by count(*) desc, id limit 1`);
  const [row] = z.array(z.object({ id: z.string() })).parse(rows);
  return row?.id ?? null;
};

/** The web around an entity, out to `depth` steps. */
export const loadGraphView = async (
  db: Database,
  center: string,
  depth: number,
  now = Date.now()
): Promise<GraphView | null> => {
  const state = viewState(db, now);
  await loadEntities(state, [center]);
  if (!state.records.entities.some((e) => e.id === center)) {
    return null;
  }
  const reached = new Set([center]);
  let frontier = [center];
  for (let step = 0; step < depth && frontier.length > 0; step += 1) {
    // oxlint-disable-next-line no-await-in-loop -- each step starts from the entities the last one reached
    await loadRelations(state, { touching: frontier });
    // oxlint-disable-next-line no-await-in-loop -- reference ties step out from the same entities
    const referenced = await loadReferenceNeighbours(state, frontier);
    frontier = [
      ...new Set([
        ...state.records.relations.flatMap((r) => [r.subjectId, r.objectId]),
        ...referenced,
      ]),
    ].filter((id) => !reached.has(id));
    for (const id of frontier) {
      reached.add(id);
    }
  }
  // Relations between the outermost entities, which no step expanded.
  await loadRelations(state, { among: [...reached] });
  return readerOf(state).graph(center, depth);
};
