import type { Database } from "@world-ledger/db";
import {
  entity,
  eventEntity,
  storyTopic,
} from "@world-ledger/db/schema/ledger";
import { sentenceRefs } from "@world-ledger/reader/refs";
import type { TopicView } from "@world-ledger/reader/views/topic";
import { and, eq, inArray } from "drizzle-orm";

import { loadFeed } from "./home";
import { loadRelations } from "./load-relations";
import { loadTopics } from "./load-stories";
import { inList, readerOf, viewState } from "./state";
import { loadSentenceRefs, loadStoriesToDraw } from "./story";

// The parties a topic's cast is chosen from: those acting in, or targeted by, its events.
const PARTY_TYPES = ["state", "organization", "armed_group", "person"] as const;
const ACTING_ROLES = ["actor", "target"] as const;

/** A topic's page: its stories drawn as on home, their arc, figures, cast and coverage. */
export const loadTopicView = async (
  db: Database,
  id: string,
  now = Date.now()
): Promise<TopicView | null> => {
  const state = viewState(db, now);
  await loadTopics(state, [id], { editions: true });
  if (!state.records.topics.some((t) => t.id === id)) {
    return null;
  }
  const members = await db
    .select({ storyId: storyTopic.storyId })
    .from(storyTopic)
    .where(eq(storyTopic.topicId, id));
  const storyIds = members.map((m) => m.storyId);
  await loadFeed(state, storyIds);
  await loadStoriesToDraw(state, storyIds, { roles: true });
  // The key actors are chosen from the parties in the topic's events; load the relations among
  // them all, so the assembler can draw the web of the ones it picks.
  const cast = await db
    .selectDistinct({ id: eventEntity.entityId })
    .from(eventEntity)
    .innerJoin(entity, eq(entity.id, eventEntity.entityId))
    .where(
      and(
        inArray(
          eventEntity.eventId,
          inList(state.records.events.map((e) => e.id))
        ),
        inArray(eventEntity.role, [...ACTING_ROLES]),
        inArray(entity.type, [...PARTY_TYPES])
      )
    );
  await loadRelations(state, { among: cast.map((c) => c.id) });
  const summary = state.editorial.topics.find((t) => t.id === id)?.summary;
  if (summary) {
    await loadSentenceRefs(state, sentenceRefs(summary));
  }
  return readerOf(state).topic(id);
};
