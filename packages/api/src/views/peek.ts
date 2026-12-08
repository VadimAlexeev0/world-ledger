import type { Database } from "@world-ledger/db";
import { referenceEnds } from "@world-ledger/views/assemble/reference";
import { sentenceRefs } from "@world-ledger/views/refs";
import type { Peek, PeekTarget } from "@world-ledger/views/views/peek";

import { loadClaimsInFull, loadEvents } from "./load-claims";
import { loadEntities, loadRoles } from "./load-entities";
import { loadRelations } from "./load-relations";
import { loadSources, loadStories } from "./load-stories";
import { readerOf, viewState } from "./state";
import type { ViewState } from "./state";
import { loadSentenceRefs } from "./story";

const loadTarget = async (
  state: ViewState,
  target: PeekTarget
): Promise<void> => {
  if (target.type === "sentence") {
    await loadClaimsInFull(state, { ids: target.claimIds });
    return;
  }
  const { id } = target;
  switch (target.type) {
    case "entity": {
      await loadEntities(state, [id]);
      await loadRoles(state, { entityIds: [id] });
      await loadEvents(state, {
        ids: state.records.roles.map((r) => r.eventId),
      });
      await loadRelations(state, { touching: [id] });
      return;
    }
    case "story": {
      await loadStories(state, [id], { editions: true });
      await loadEvents(state, { storyIds: [id] });
      await loadClaimsInFull(state, {
        eventIds: state.records.events.map((e) => e.id),
      });
      const lead = state.editorial.stories.find((s) => s.id === id)?.standfirst;
      if (lead) {
        await loadSentenceRefs(state, sentenceRefs(lead.slice(0, 1)));
      }
      return;
    }
    case "event": {
      await loadEvents(state, { ids: [id] });
      await loadClaimsInFull(state, { eventIds: [id] });
      return;
    }
    case "claim": {
      await loadClaimsInFull(state, { ids: [id] });
      return;
    }
    default: {
      // A tie from reference data is no row: its two entities make it again (architecture.md §6).
      const ends = referenceEnds(id);
      if (ends) {
        await loadEntities(state, [ends.subjectId, ends.objectId]);
        await loadRelations(state, { among: [ends.subjectId, ends.objectId] });
        return;
      }
      await loadRelations(state, { ids: [id] });
      await loadClaimsInFull(state, {
        ids: state.records.relationClaims.map((c) => c.claimId),
      });
    }
  }
};

/** A small view of one record, loaded on its own for a preview in place. */
export const loadPeek = async (
  db: Database,
  target: PeekTarget,
  now = Date.now()
): Promise<Peek | null> => {
  const state = viewState(db, now);
  await loadSources(state);
  await loadTarget(state, target);
  return readerOf(state).peek(target);
};
