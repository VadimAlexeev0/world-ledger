import { entity } from "@world-ledger/db/schema/ledger";
import { and, eq, inArray, isNull, like, or } from "drizzle-orm";
import { z } from "zod";

import { loadEntities } from "./load-entities";
import { loadSources } from "./load-stories";
import { inList, shown } from "./state";
import type { ViewState } from "./state";

// The entities a reference tie may join to some loaded ones (architecture.md §6): the items their
// Wikidata facts name, the entities whose facts name them (a state names its head of state), and
// the state a source-list outlet or ministry belongs to. Loads them and returns their IDs, so the
// graph can step along a tie no claim states.

const QID = /^Q[1-9]\d*$/u;
const idRows = z.array(z.object({ id: z.string() }));

export const loadReferenceNeighbours = async (
  state: ViewState,
  ids: readonly string[]
): Promise<string[]> => {
  const wanted = new Set(ids);
  const held = state.records.entities.filter((e) => wanted.has(e.id));
  const named = [
    ...new Set(
      held.flatMap((e) =>
        (e.facts ?? []).flatMap((f) =>
          f.values.flatMap((v) => (v.qid ? [v.qid] : []))
        )
      )
    ),
  ];
  // Checked before it goes into a pattern, though a stored QID always has this form. A state is
  // never looked for in others' facts: everything seated in it names it.
  const own = held.flatMap((e) =>
    e.type !== "state" && e.qid && QID.test(e.qid) ? [e.qid] : []
  );
  await loadSources(state);
  const sourceNames = new Set(
    state.records.sources.map((s) => s.name.trim().toLowerCase())
  );
  const countries = [
    ...new Set(
      held.flatMap((e) => {
        const listed = state.records.sources.find(
          (s) =>
            s.country &&
            s.name.trim().toLowerCase() === e.name.trim().toLowerCase()
        );
        return listed?.country && sourceNames.size > 0 ? [listed.country] : [];
      })
    ),
  ];
  const where = [
    ...(named.length > 0 ? [inArray(entity.qid, inList(named))] : []),
    ...own.map((qid) => like(entity.wikidata, `%"qid":"${qid}"%`)),
    ...(countries.length > 0
      ? [
          and(
            eq(entity.type, "state"),
            inArray(entity.country, inList(countries))
          ),
        ]
      : []),
  ];
  if (where.length === 0) {
    return [];
  }
  const rows = idRows.parse(
    await state.db
      .select({ id: entity.id })
      .from(entity)
      .where(
        and(
          or(...where),
          shown(state, entity.visibility, entity.id),
          isNull(entity.mergedInto)
        )
      )
  );
  const found = rows.map((r) => r.id).filter((id) => !wanted.has(id));
  await loadEntities(state, found);
  return found;
};
