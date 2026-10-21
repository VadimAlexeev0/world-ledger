import { entity, eventEntity } from "@world-ledger/db/schema/ledger";
import { and, inArray, isNull, or } from "drizzle-orm";

import { loadEntityEditions } from "./load-editions";
import { entityRecord } from "./rows";
import { addNew, fresh, inList, shown } from "./state";
import type { ViewState } from "./state";

/** Entities by ID; with `editions`, their profiles too. */
export const loadEntities = async (
  state: ViewState,
  ids: Iterable<string>,
  { editions = false } = {}
): Promise<void> => {
  const wanted = [...ids];
  if (editions) {
    await loadEntityEditions(state, wanted);
  }
  const list = fresh(state, "entities", wanted);
  if (list.length === 0) {
    return;
  }
  const rows = await state.db
    .select()
    .from(entity)
    .where(
      and(
        inArray(entity.id, inList(list)),
        shown(state, entity.visibility, entity.id),
        isNull(entity.mergedInto)
      )
    );
  state.records.entities.push(...rows.map(entityRecord));
};

/** Who took part in some events, or every event some entities took part in. */
export const loadRoles = async (
  state: ViewState,
  by: { eventIds?: Iterable<string>; entityIds?: Iterable<string> }
): Promise<void> => {
  const eventIds = fresh(state, "rolesOfEvent", by.eventIds ?? []);
  const entityIds = fresh(state, "rolesOfEntity", by.entityIds ?? []);
  const where = [
    ...(eventIds.length > 0
      ? [inArray(eventEntity.eventId, inList(eventIds))]
      : []),
    ...(entityIds.length > 0
      ? [inArray(eventEntity.entityId, inList(entityIds))]
      : []),
  ];
  if (where.length === 0) {
    return;
  }
  const rows = await state.db
    .select()
    .from(eventEntity)
    .where(or(...where));
  addNew(
    state.records.roles,
    rows,
    (r) => `${r.eventId}|${r.entityId}|${r.role}`
  );
  await loadEntities(
    state,
    rows.map((r) => r.entityId)
  );
};
