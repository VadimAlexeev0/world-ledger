import type { document, source } from "@world-ledger/db/schema/ingest";
import type {
  assertion,
  claim,
  entity,
  event,
  feedEntry,
  relation,
  story,
  topic,
} from "@world-ledger/db/schema/ledger";
import { shownLine } from "@world-ledger/domain/entity-kinds";
import { diedOf, tieFacts } from "@world-ledger/domain/reference-ties";
import type {
  AssertionRecord,
  ClaimRecord,
  DocumentRecord,
  EntityRecord,
  EventRecord,
  RelationRecord,
  SourceRecord,
  StoryRecord,
  TopicRecord,
  UpdateRecord,
} from "@world-ledger/views/records";

// Ledger rows as the records the reader's assembler reads. Times become epoch milliseconds.

const ms = (date: Date): number => date.getTime();
const msOrNull = (date: Date | null): number | null =>
  date === null ? null : date.getTime();

export const topicRecord = (row: typeof topic.$inferSelect): TopicRecord => ({
  id: row.id,
  slug: row.slug,
  name: row.name,
});

export const storyRecord = (
  row: typeof story.$inferSelect,
  fromEdition: Pick<StoryRecord, "title" | "topicIds" | "eventHeadlines">
): StoryRecord => ({
  id: row.id,
  status: row.status,
  significance: row.significance,
  lastMaterialAt: msOrNull(row.lastMaterialAt),
  edited: row.revision > 0,
  ...fromEdition,
});

export const eventRecord = (row: typeof event.$inferSelect): EventRecord => ({
  id: row.id,
  storyId: row.storyId,
  headline: row.headline,
  type: row.type,
  family: row.family,
  placeEntityId: row.placeEntityId,
  place: row.placeLabel,
  country: row.country,
  timeStart: ms(row.timeStart),
  timePrecision: row.timePrecision,
  impact: row.impact,
  scheduled: row.scheduled,
  background: row.background,
  createdAt: ms(row.createdAt),
});

export const claimRecord = (row: typeof claim.$inferSelect): ClaimRecord => ({
  id: row.id,
  eventId: row.eventId,
  proposition: row.proposition,
  modality: row.modality,
  highImpact: row.highImpact,
  selfAttested: row.selfAttested,
  central: row.central,
  quantity: row.quantity,
  timeStart: msOrNull(row.timeStart),
  timePrecision: row.timePrecision,
  label: row.label,
  createdAt: ms(row.createdAt),
});

export const assertionRecord = (
  row: typeof assertion.$inferSelect
): AssertionRecord => ({
  id: row.id,
  claimId: row.claimId,
  documentId: row.documentId,
  sourceId: row.sourceId,
  actorEntityId: row.actorEntityId,
  actorLabel: row.actorLabel,
  relayChain: row.relayChain,
  stance: row.stance,
  span: row.text,
  spanEnglish: row.textEnglish,
  language: row.language,
});

export const sourceRecord = (
  row: typeof source.$inferSelect
): SourceRecord => ({
  id: row.id,
  name: row.name,
  kind: row.kind,
  bloc: row.bloc,
  originGroup: row.originGroup,
  country: row.country,
});

export const documentRecord = (
  row: typeof document.$inferSelect
): DocumentRecord => ({
  id: row.id,
  sourceId: row.sourceId,
  url: row.url,
  title: row.title,
  publishedAt: msOrNull(row.publishedAt),
});

export const entityRecord = (
  row: typeof entity.$inferSelect,
  lineByOwner = false
): EntityRecord => ({
  id: row.id,
  name: row.name,
  type: row.type,
  qid: row.qid,
  // A line naming another kind of thing is not shown (entity-kinds.ts).
  description: shownLine(row.type, row.description),
  wikidataDescription: row.wikidataDescription,
  ...(lineByOwner ? { lineByOwner } : {}),
  country: row.country,
  image: row.image,
  coords:
    row.longitude === null || row.latitude === null
      ? null
      : [row.longitude, row.latitude],
  facts: tieFacts(row.wikidata),
  died: diedOf(row.wikidata),
});

export const relationRecord = (
  row: typeof relation.$inferSelect
): RelationRecord => ({
  id: row.id,
  subjectId: row.subjectId,
  type: row.type,
  objectId: row.objectId,
  validFrom: row.validFrom,
  validTo: row.validTo,
  proposedReason: row.proposedReason,
});

export const updateRecord = (
  row: typeof feedEntry.$inferSelect
): UpdateRecord => ({
  id: row.id,
  storyId: row.storyId,
  eventId: row.eventId,
  kind: row.kind,
  headline: row.headline,
  claimIds: row.claimIds,
  at: ms(row.createdAt),
});
