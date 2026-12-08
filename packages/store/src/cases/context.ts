import type { Database } from "@world-ledger/db";
import { document, source } from "@world-ledger/db/schema/ingest";
import {
  agentSession,
  agentTurn,
  assertion,
  assessment,
  claim,
  correction,
  edition,
  entity,
  event,
  eventEntity,
  marker,
  relation,
  relationClaim,
  story,
  topic,
} from "@world-ledger/db/schema/ledger";
import { promptRevision } from "@world-ledger/db/schema/prompts";
import type { FaultKind } from "@world-ledger/domain/vocabulary";
import { and, asc, desc, eq, inArray } from "drizzle-orm";

// What surrounds an owner action, captured without asking (LEARNING-PLAN.md §3): the agent whose
// work it is about and its session, the source, story and entities involved, the kind for a
// "kind" scope, and the record as it stood. One subject, a few indexed reads.

export interface CaseSubject {
  kind: string;
  id: string;
}

export interface CaseContext {
  label: string | null;
  agent: string | null;
  sessionId: string | null;
  model: string | null;
  promptRevision: string | null;
  sourceId: string | null;
  storyId: string | null;
  entityIds: string[];
  kindKey: string | null;
  before: unknown;
}

const NOTHING: CaseContext = {
  label: null,
  agent: null,
  sessionId: null,
  model: null,
  promptRevision: null,
  sourceId: null,
  storyId: null,
  entityIds: [],
  kindKey: null,
  before: null,
};

const LABEL = 160;
const clip = (text: string) =>
  text.length > LABEL ? `${text.slice(0, LABEL - 1)}…` : text;

// The faults that are the reader's on a story or an entity: what it filed, merged or named. The
// rest are the editor's, who writes the edition and the profile and judges each claim.
const READER_ON_STORY = new Set<FaultKind>([
  "out_of_scope",
  "duplicate",
  "wrong_link",
]);
const READER_ON_ENTITY = new Set<FaultKind>([
  "out_of_scope",
  "duplicate",
  "wrong_link",
  "wrong_name",
]);

/** The reader's latest session on a document. */
const readerOf = async (db: Database, documentId: string) => {
  const [row] = await db
    .select({ id: agentSession.id })
    .from(agentSession)
    .where(
      and(
        eq(agentSession.subjectKind, "document"),
        eq(agentSession.subjectId, documentId),
        eq(agentSession.agent, "reader")
      )
    )
    .orderBy(desc(agentSession.startedAt))
    .limit(1);
  return row?.id ?? null;
};

/** The session that wrote a subject's latest edition. */
const editionSessionOf = async (
  db: Database,
  kind: "story" | "entity",
  id: string
) => {
  const [row] = await db
    .select({ sessionId: edition.sessionId })
    .from(edition)
    .where(and(eq(edition.subjectKind, kind), eq(edition.subjectId, id)))
    .orderBy(desc(edition.revision))
    .limit(1);
  return row?.sessionId ?? null;
};

/** A claim's first report: the document that brought it, its source and its speaker. */
const firstAssertion = async (db: Database, claimId: string) => {
  const [row] = await db
    .select({
      documentId: assertion.documentId,
      sourceId: assertion.sourceId,
      actorEntityId: assertion.actorEntityId,
    })
    .from(assertion)
    .where(eq(assertion.claimId, claimId))
    .orderBy(asc(assertion.createdAt))
    .limit(1);
  return row ?? null;
};

/** An event's first claim. */
const firstClaim = async (db: Database, eventId: string) => {
  const [row] = await db
    .select({ id: claim.id })
    .from(claim)
    .where(eq(claim.eventId, eventId))
    .orderBy(asc(claim.createdAt))
    .limit(1);
  return row?.id ?? null;
};

/** Who an event's first report came from: its document's reader session and source. */
const readingOfEvent = async (db: Database, eventId: string) => {
  const claimId = await firstClaim(db, eventId);
  const first = claimId ? await firstAssertion(db, claimId) : null;
  return {
    sessionId: first ? await readerOf(db, first.documentId) : null,
    sourceId: first?.sourceId ?? null,
  };
};

const claimContext = async (
  db: Database,
  id: string,
  fault: FaultKind
): Promise<CaseContext> => {
  const [row] = await db
    .select({
      proposition: claim.proposition,
      label: claim.label,
      modality: claim.modality,
      storyId: event.storyId,
      family: event.family,
    })
    .from(claim)
    .innerJoin(event, eq(event.id, claim.eventId))
    .where(eq(claim.id, id));
  if (!row) {
    return NOTHING;
  }
  const first = await firstAssertion(db, id);
  let agent = "reader";
  let sessionId = first ? await readerOf(db, first.documentId) : null;
  // A trust label is the story editor's judgement.
  if (fault === "wrong_standing") {
    const [judged] = await db
      .select({ sessionId: assessment.sessionId })
      .from(assessment)
      .where(eq(assessment.claimId, id))
      .orderBy(desc(assessment.createdAt))
      .limit(1);
    agent = "story_editor";
    sessionId = judged?.sessionId ?? null;
  }
  return {
    ...NOTHING,
    label: `Claim: ${clip(row.proposition)}`,
    agent,
    sessionId,
    sourceId: first?.sourceId ?? null,
    storyId: row.storyId,
    entityIds: first?.actorEntityId ? [first.actorEntityId] : [],
    kindKey: row.family,
    before: {
      proposition: row.proposition,
      label: row.label,
      modality: row.modality,
    },
  };
};

const assertionContext = async (
  db: Database,
  id: string
): Promise<CaseContext> => {
  const [row] = await db
    .select({
      actorLabel: assertion.actorLabel,
      actorEntityId: assertion.actorEntityId,
      text: assertion.text,
      stance: assertion.stance,
      documentId: assertion.documentId,
      sourceId: assertion.sourceId,
      storyId: event.storyId,
      family: event.family,
    })
    .from(assertion)
    .innerJoin(claim, eq(claim.id, assertion.claimId))
    .innerJoin(event, eq(event.id, claim.eventId))
    .where(eq(assertion.id, id));
  if (!row) {
    return NOTHING;
  }
  return {
    ...NOTHING,
    label: `${row.actorLabel}: ${clip(row.text)}`,
    agent: "reader",
    sessionId: await readerOf(db, row.documentId),
    sourceId: row.sourceId,
    storyId: row.storyId,
    entityIds: row.actorEntityId ? [row.actorEntityId] : [],
    kindKey: row.family,
    before: {
      actorLabel: row.actorLabel,
      actorEntityId: row.actorEntityId,
      stance: row.stance,
      text: row.text,
    },
  };
};

const eventContext = async (db: Database, id: string): Promise<CaseContext> => {
  const [row] = await db
    .select({
      headline: event.headline,
      type: event.type,
      family: event.family,
      storyId: event.storyId,
    })
    .from(event)
    .where(eq(event.id, id));
  if (!row) {
    return NOTHING;
  }
  const reading = await readingOfEvent(db, id);
  return {
    ...NOTHING,
    label: `Event: ${clip(row.headline)}`,
    agent: "reader",
    ...reading,
    storyId: row.storyId,
    kindKey: row.family,
    before: { headline: row.headline, type: row.type },
  };
};

const storyContext = async (
  db: Database,
  id: string,
  fault: FaultKind
): Promise<CaseContext> => {
  const [row] = await db
    .select({ title: story.title, status: story.status })
    .from(story)
    .where(eq(story.id, id));
  if (!row) {
    return NOTHING;
  }
  const [first] = await db
    .select({ id: event.id, family: event.family })
    .from(event)
    .where(eq(event.storyId, id))
    .orderBy(asc(event.timeStart))
    .limit(1);
  const byReader = READER_ON_STORY.has(fault);
  const reading =
    byReader && first
      ? await readingOfEvent(db, first.id)
      : { sessionId: null, sourceId: null };
  return {
    ...NOTHING,
    label: `Story: ${clip(row.title)}`,
    agent: byReader ? "reader" : "story_editor",
    sessionId: byReader
      ? reading.sessionId
      : await editionSessionOf(db, "story", id),
    sourceId: reading.sourceId,
    storyId: id,
    kindKey: first?.family ?? null,
    before: { title: row.title, status: row.status },
  };
};

/** The reader session that first named an entity: its first speaker's or event's document. */
const readerOfEntity = async (db: Database, id: string) => {
  const [spoke] = await db
    .select({ documentId: assertion.documentId, sourceId: assertion.sourceId })
    .from(assertion)
    .where(eq(assertion.actorEntityId, id))
    .orderBy(asc(assertion.createdAt))
    .limit(1);
  if (spoke) {
    return {
      sessionId: await readerOf(db, spoke.documentId),
      sourceId: spoke.sourceId,
    };
  }
  const [inEvent] = await db
    .select({ eventId: eventEntity.eventId })
    .from(eventEntity)
    .where(eq(eventEntity.entityId, id))
    .limit(1);
  return inEvent
    ? readingOfEvent(db, inEvent.eventId)
    : { sessionId: null, sourceId: null };
};

const entityContext = async (
  db: Database,
  id: string,
  fault: FaultKind
): Promise<CaseContext> => {
  const [row] = await db
    .select({
      name: entity.name,
      type: entity.type,
      description: entity.description,
      qid: entity.qid,
    })
    .from(entity)
    .where(eq(entity.id, id));
  if (!row) {
    return NOTHING;
  }
  const byReader = READER_ON_ENTITY.has(fault);
  const reading = byReader
    ? await readerOfEntity(db, id)
    : { sessionId: await editionSessionOf(db, "entity", id), sourceId: null };
  return {
    ...NOTHING,
    label: `${row.type === "person" ? "Person" : "Entity"}: ${row.name}`,
    agent: byReader ? "reader" : "entity_editor",
    ...reading,
    entityIds: [id],
    kindKey: row.type,
    before: {
      name: row.name,
      type: row.type,
      description: row.description,
      qid: row.qid,
    },
  };
};

const relationContext = async (
  db: Database,
  id: string,
  fault: FaultKind
): Promise<CaseContext> => {
  const [row] = await db
    .select({
      subjectId: relation.subjectId,
      type: relation.type,
      objectId: relation.objectId,
    })
    .from(relation)
    .where(eq(relation.id, id));
  if (!row) {
    return NOTHING;
  }
  const [backing] = await db
    .select({ claimId: relationClaim.claimId })
    .from(relationClaim)
    .where(eq(relationClaim.relationId, id))
    .limit(1);
  const [fromClaim, names] = await Promise.all([
    backing ? claimContext(db, backing.claimId, fault) : NOTHING,
    db
      .select({ id: entity.id, name: entity.name })
      .from(entity)
      .where(inArray(entity.id, [row.subjectId, row.objectId])),
  ]);
  const nameOf = (entityId: string) =>
    names.find((n) => n.id === entityId)?.name ?? entityId;
  return {
    ...fromClaim,
    label: clip(
      `${nameOf(row.subjectId)} ${row.type.replaceAll("_", " ")} ${nameOf(row.objectId)}`
    ),
    entityIds: [row.subjectId, row.objectId],
    kindKey: row.type,
    before: row,
  };
};

const topicContext = async (db: Database, id: string): Promise<CaseContext> => {
  const [row] = await db
    .select({ name: topic.name })
    .from(topic)
    .where(eq(topic.id, id));
  return row
    ? { ...NOTHING, label: `Topic: ${row.name}`, before: { name: row.name } }
    : NOTHING;
};

const documentContext = async (
  db: Database,
  id: string
): Promise<CaseContext> => {
  const [row] = await db
    .select({
      title: document.title,
      url: document.url,
      sourceId: document.sourceId,
    })
    .from(document)
    .where(eq(document.id, id));
  return row
    ? {
        ...NOTHING,
        label: `Document: ${clip(row.title ?? row.url)}`,
        agent: "reader",
        sourceId: row.sourceId,
        before: { title: row.title, url: row.url },
      }
    : NOTHING;
};

const sourceContext = async (
  db: Database,
  id: string
): Promise<CaseContext> => {
  const [row] = await db
    .select({ name: source.name })
    .from(source)
    .where(eq(source.id, id));
  return row
    ? { ...NOTHING, label: `Source: ${row.name}`, sourceId: id }
    : NOTHING;
};

const revisionContext = async (
  db: Database,
  id: string
): Promise<CaseContext> => {
  const [row] = await db
    .select({
      agent: promptRevision.agent,
      n: promptRevision.n,
      title: promptRevision.title,
      status: promptRevision.status,
    })
    .from(promptRevision)
    .where(eq(promptRevision.id, id));
  return row
    ? {
        ...NOTHING,
        label: `Prompt ${row.agent} r${row.n}: ${row.title}`,
        promptRevision: id,
        before: { status: row.status },
      }
    : NOTHING;
};

/** A session's model, from its first turn, and the prompt revision it ran. */
const sessionDetails = async (db: Database, sessionId: string) => {
  const [[session], [turn]] = await Promise.all([
    db
      .select({
        agent: agentSession.agent,
        promptRevision: agentSession.promptRevision,
      })
      .from(agentSession)
      .where(eq(agentSession.id, sessionId)),
    db
      .select({ model: agentTurn.model })
      .from(agentTurn)
      .where(eq(agentTurn.sessionId, sessionId))
      .orderBy(asc(agentTurn.n))
      .limit(1),
  ]);
  return {
    agent: session?.agent ?? null,
    promptRevision: session?.promptRevision ?? null,
    model: turn?.model ?? null,
  };
};

const LEDGER_KINDS = new Set([
  "claim",
  "assertion",
  "event",
  "story",
  "entity",
  "relation",
  "topic",
]);

/** A ledger record's context, without its session's details. */
const recordContext = (
  db: Database,
  subject: CaseSubject,
  fault: FaultKind
): Promise<CaseContext> => {
  switch (subject.kind) {
    case "claim": {
      return claimContext(db, subject.id, fault);
    }
    case "assertion": {
      return assertionContext(db, subject.id);
    }
    case "event": {
      return eventContext(db, subject.id);
    }
    case "story": {
      return storyContext(db, subject.id, fault);
    }
    case "entity": {
      return entityContext(db, subject.id, fault);
    }
    case "relation": {
      return relationContext(db, subject.id, fault);
    }
    case "topic": {
      return topicContext(db, subject.id);
    }
    case "document": {
      return documentContext(db, subject.id);
    }
    case "source": {
      return sourceContext(db, subject.id);
    }
    case "prompt_revision": {
      return revisionContext(db, subject.id);
    }
    default: {
      return Promise.resolve(NOTHING);
    }
  }
};

/** An auditor's proposal: the auditor's session, around the record it would change. */
const proposalContext = async (
  db: Database,
  id: string,
  fault: FaultKind
): Promise<CaseContext> => {
  const [row] = await db
    .select({
      subjectKind: correction.subjectKind,
      subjectId: correction.subjectId,
      action: correction.action,
      reason: correction.reason,
      author: correction.author,
    })
    .from(correction)
    .where(eq(correction.id, id));
  if (!row) {
    return NOTHING;
  }
  const [around, [auditor]] = await Promise.all([
    LEDGER_KINDS.has(row.subjectKind)
      ? recordContext(db, { kind: row.subjectKind, id: row.subjectId }, fault)
      : Promise.resolve(NOTHING),
    // The author is the auditor's session, or the owner's user ID for the owner's own.
    db
      .select({ id: agentSession.id })
      .from(agentSession)
      .where(eq(agentSession.id, row.author)),
  ]);
  return {
    ...around,
    label: `Proposal to ${row.action.replace("audit_edit", "edit")} ${around.label ?? row.subjectId}`,
    agent: "auditor",
    sessionId: auditor?.id ?? null,
    before: { ...row, record: around.before },
  };
};

/** A flag: the work it flags, and the flag. */
const flagContext = async (
  db: Database,
  id: string,
  fault: FaultKind
): Promise<CaseContext> => {
  const [row] = await db
    .select({
      subjectKind: marker.subjectKind,
      subjectId: marker.subjectId,
      kind: marker.kind,
      origin: marker.origin,
      reason: marker.reason,
    })
    .from(marker)
    .where(eq(marker.id, id));
  if (!row) {
    return NOTHING;
  }
  const around = await recordContext(
    db,
    { kind: row.subjectKind, id: row.subjectId },
    fault
  );
  return {
    ...around,
    label: `Flag (${row.kind.replaceAll("_", " ")}) on ${around.label ?? row.subjectId}`,
    before: { flag: row, record: around.before },
  };
};

/** Everything captured about an action's subject. */
export const caseContext = async (
  db: Database,
  subject: CaseSubject,
  fault: FaultKind
): Promise<CaseContext> => {
  let context: CaseContext;
  if (subject.kind === "correction") {
    context = await proposalContext(db, subject.id, fault);
  } else if (subject.kind === "marker") {
    context = await flagContext(db, subject.id, fault);
  } else {
    context = await recordContext(db, subject, fault);
  }
  if (!context.sessionId) {
    return context;
  }
  const details = await sessionDetails(db, context.sessionId);
  return {
    ...context,
    agent: details.agent ?? context.agent,
    model: details.model,
    promptRevision: details.promptRevision ?? context.promptRevision,
  };
};
