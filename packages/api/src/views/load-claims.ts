import { document } from "@world-ledger/db/schema/ingest";
import {
  assertion,
  claim,
  claimRelation,
  event,
} from "@world-ledger/db/schema/ledger";
import { and, eq, inArray, isNull, or } from "drizzle-orm";

import { loadEntities } from "./load-entities";
import { loadStories } from "./load-stories";
import {
  assertionRecord,
  claimRecord,
  documentRecord,
  eventRecord,
} from "./rows";
import { addNew, fresh, inList } from "./state";
import type { ViewState } from "./state";

/** Events by ID, or every event of some stories; each comes with its story's title. */
export const loadEvents = async (
  state: ViewState,
  by: { ids?: Iterable<string>; storyIds?: Iterable<string> }
): Promise<void> => {
  const ids = fresh(state, "events", by.ids ?? []);
  const storyIds = fresh(state, "eventsOfStory", by.storyIds ?? []);
  const where = [
    ...(ids.length > 0 ? [inArray(event.id, inList(ids))] : []),
    ...(storyIds.length > 0 ? [inArray(event.storyId, inList(storyIds))] : []),
  ];
  if (where.length === 0) {
    return;
  }
  const rows = await state.db
    .select()
    .from(event)
    .where(
      and(
        or(...where),
        eq(event.visibility, "visible"),
        isNull(event.mergedInto)
      )
    );
  addNew(state.records.events, rows.map(eventRecord), (e) => e.id);
  fresh(
    state,
    "events",
    rows.map((r) => r.id)
  );
  await loadStories(
    state,
    rows.map((r) => r.storyId)
  );
};

/** Claims by ID, or every claim of some events; the events they belong to come with them. */
export const loadClaims = async (
  state: ViewState,
  by: { ids?: Iterable<string>; eventIds?: Iterable<string> }
): Promise<void> => {
  const ids = fresh(state, "claims", by.ids ?? []);
  const eventIds = fresh(state, "claimsOfEvent", by.eventIds ?? []);
  const where = [
    ...(ids.length > 0 ? [inArray(claim.id, inList(ids))] : []),
    ...(eventIds.length > 0 ? [inArray(claim.eventId, inList(eventIds))] : []),
  ];
  if (where.length === 0) {
    return;
  }
  const rows = await state.db
    .select()
    .from(claim)
    .where(
      and(
        or(...where),
        eq(claim.visibility, "visible"),
        isNull(claim.mergedInto)
      )
    );
  addNew(state.records.claims, rows.map(claimRecord), (c) => c.id);
  fresh(
    state,
    "claims",
    rows.map((r) => r.id)
  );
  await loadEvents(state, { ids: rows.map((r) => r.eventId) });
};

export const loadDocuments = async (
  state: ViewState,
  ids: Iterable<string>
): Promise<void> => {
  const list = fresh(state, "documents", ids);
  if (list.length > 0) {
    const rows = await state.db
      .select()
      .from(document)
      .where(inArray(document.id, inList(list)));
    state.records.documents.push(...rows.map(documentRecord));
  }
};

/** The assertions behind some claims, with the documents they cite and the parties who made them. */
export const loadAssertions = async (
  state: ViewState,
  claimIds: Iterable<string>
): Promise<void> => {
  const list = fresh(state, "assertionsOfClaim", claimIds);
  if (list.length === 0) {
    return;
  }
  const rows = await state.db
    .select()
    .from(assertion)
    .where(
      and(
        inArray(assertion.claimId, inList(list)),
        eq(assertion.visibility, "visible")
      )
    );
  addNew(state.records.assertions, rows.map(assertionRecord), (a) => a.id);
  await loadDocuments(
    state,
    rows.map((r) => r.documentId)
  );
  await loadEntities(
    state,
    rows.flatMap((r) => (r.actorEntityId ? [r.actorEntityId] : []))
  );
};

/** Assertions by ID, as quotes name them: their claims and the claims' evidence. */
export const loadAssertionsById = async (
  state: ViewState,
  ids: Iterable<string>
): Promise<void> => {
  const list = [...ids];
  if (list.length === 0) {
    return;
  }
  const rows = await state.db
    .select({ claimId: assertion.claimId })
    .from(assertion)
    .where(inArray(assertion.id, inList(list)));
  const claimIds = rows.map((r) => r.claimId);
  await loadClaims(state, { ids: claimIds });
  await loadAssertions(state, claimIds);
};

/** How some claims relate to others: contradicts, competes, refines. */
export const loadClaimRelations = async (
  state: ViewState,
  claimIds: Iterable<string>
): Promise<void> => {
  const list = fresh(state, "claimRelationsOfClaim", claimIds);
  if (list.length === 0) {
    return;
  }
  const rows = await state.db
    .select()
    .from(claimRelation)
    .where(
      or(
        inArray(claimRelation.claimId, inList(list)),
        inArray(claimRelation.otherClaimId, inList(list))
      )
    );
  addNew(
    state.records.claimRelations,
    rows,
    (r) => `${r.claimId}>${r.otherClaimId}`
  );
};

/** The claims an entity made itself, for its track record. */
export const loadClaimsAssertedBy = async (
  state: ViewState,
  entityId: string
): Promise<void> => {
  const rows = await state.db
    .select()
    .from(assertion)
    .where(
      and(
        eq(assertion.actorEntityId, entityId),
        eq(assertion.stance, "asserts"),
        eq(assertion.visibility, "visible")
      )
    );
  addNew(state.records.assertions, rows.map(assertionRecord), (a) => a.id);
  await loadDocuments(
    state,
    rows.map((r) => r.documentId)
  );
  await loadClaims(state, { ids: rows.map((r) => r.claimId) });
};

/** Claims with everything a claim view shows: evidence, parties, rivals. */
export const loadClaimsInFull = async (
  state: ViewState,
  by: { ids?: Iterable<string>; eventIds?: Iterable<string> }
): Promise<void> => {
  await loadClaims(state, by);
  const ids = state.records.claims.map((c) => c.id);
  await loadAssertions(state, ids);
  await loadClaimRelations(state, ids);
};
