import type {
  CitableClaim,
  ProfileContext,
} from "@world-ledger/domain/contracts/check-profile";
import type {
  UpkeepContext,
  UpkeepEntity,
  UpkeepRelation,
} from "@world-ledger/domain/contracts/check-upkeep";
import type { WikidataFact, WikidataItem } from "@world-ledger/domain/wikidata";

import type { Memory } from "../harness/session";
import type { DossierClaim, EntityDossier, EntityEditorContext } from "./ports";

// What an entity editor session remembers between steps: the dossier it was shown, every ledger ID
// and Wikidata item shown since, and claims it found through tools. Every check runs against these,
// so a step replayed after a restart checks against what the model saw, not the ledger as it is now.

export interface EditorMemory {
  dossier?: EntityDossier;
  // Ledger IDs shown in the dossier and in tool answers.
  seen?: string[];
  // Wikidata items shown: matches for its name and search answers.
  qids?: string[];
  // Claims shown by tools, loaded when the editor cites them.
  extra?: DossierClaim[];
  // Items read for a Wikidata ID the editor gave.
  items?: Record<string, WikidataItem | null>;
  // What code set aside, for the session's outcome.
  notes?: string[];
}

export const editorMemory = (memory: Memory): EditorMemory =>
  memory as EditorMemory;

export const dossierOf = (memory: Memory): EntityDossier => {
  const { dossier } = editorMemory(memory);
  if (!dossier) {
    throw new Error("the session has no dossier: the opening was not read");
  }
  return dossier;
};

/** Every ledger ID the dossier shows. */
const dossierIds = (d: EntityDossier): string[] => [
  d.entity.id,
  ...d.named.map((e) => e.id),
  ...d.duplicates.map((e) => e.id),
  ...d.events.flatMap((e) => [e.id, e.storyId]),
  ...d.claims.flatMap((c) => [c.id, c.eventId]),
  ...d.relations.flatMap((r) => [
    r.id,
    r.subject.id,
    r.object.id,
    ...r.backing.map((b) => b.claimId),
  ]),
];

export const noteDossier = (memory: Memory, dossier: EntityDossier): void => {
  const m = editorMemory(memory);
  m.dossier = dossier;
  m.seen = [...new Set([...(m.seen ?? []), ...dossierIds(dossier)])];
  m.qids = [
    ...new Set([
      ...(m.qids ?? []),
      ...dossier.wikidataHits.map((h) => h.qid),
      ...(dossier.entity.qid ? [dossier.entity.qid] : []),
    ]),
  ];
};

export const noteQids = (memory: Memory, qids: string[]): void => {
  const m = editorMemory(memory);
  m.qids = [...new Set([...(m.qids ?? []), ...qids])];
};

export const noteSetAside = (memory: Memory, note: string): void => {
  const m = editorMemory(memory);
  m.notes = [...(m.notes ?? []), note];
};

/** Claims the editor may cite: the dossier's and those it found through tools. */
export const claimsOf = (memory: Memory): Map<string, DossierClaim> => {
  const m = editorMemory(memory);
  return new Map(
    [...(m.dossier?.claims ?? []), ...(m.extra ?? [])].map((c) => [c.id, c])
  );
};

/** Claims shown by tools that the editor now names: loaded once, then remembered. */
export const loadShownClaims = async (
  ctx: EntityEditorContext,
  memory: Memory,
  ids: string[]
): Promise<void> => {
  const m = editorMemory(memory);
  const known = claimsOf(memory);
  const seen = new Set(m.seen);
  const missing = [
    ...new Set(
      ids.filter((id) => id.startsWith("cl_") && seen.has(id) && !known.has(id))
    ),
  ];
  if (missing.length > 0) {
    m.extra = [...(m.extra ?? []), ...(await ctx.ports.claims(missing))];
  }
};

/** The item the entity is (its own, or the one the editor gave it), as read this session. */
export const itemOf = (
  memory: Memory,
  qid: string | null
): WikidataItem | null => {
  const m = editorMemory(memory);
  if (qid && m.items && qid in m.items) {
    return m.items[qid] ?? null;
  }
  return m.dossier?.item ?? null;
};

export const factsOf = (
  memory: Memory,
  qid: string | null
): Map<string, WikidataFact> =>
  new Map((itemOf(memory, qid)?.facts ?? []).map((f) => [f.id, f]));

const citable = (c: DossierClaim): CitableClaim => ({
  id: c.id,
  proposition: c.proposition,
  label: c.label,
  time: c.time,
});

export const profileContext = (
  memory: Memory,
  qid: string | null
): ProfileContext => {
  const dossier = dossierOf(memory);
  return {
    entityId: dossier.entity.id,
    claims: new Map(
      [...claimsOf(memory).values()].map((c) => [c.id, citable(c)])
    ),
    facts: factsOf(memory, qid),
    linkable: new Set(
      (editorMemory(memory).seen ?? []).filter((id) =>
        /^(?:ent|ev|st|cl)_/u.test(id)
      )
    ),
    current: {
      type: dossier.entity.type,
      description: dossier.entity.description,
    },
  };
};

export const upkeepContext = (memory: Memory): UpkeepContext => {
  const dossier = dossierOf(memory);
  const m = editorMemory(memory);
  const entities = new Map<string, UpkeepEntity>();
  // Entities a tool showed by ID only are named by their ID.
  for (const id of m.seen ?? []) {
    if (id.startsWith("ent_")) {
      entities.set(id, { id, name: id });
    }
  }
  for (const e of [...dossier.named, ...dossier.duplicates]) {
    entities.set(e.id, { id: e.id, name: e.name });
  }
  for (const r of dossier.relations) {
    entities.set(r.subject.id, r.subject);
    entities.set(r.object.id, r.object);
  }
  entities.delete(dossier.entity.id);
  const relations = new Map<string, UpkeepRelation>(
    dossier.relations.map((r) => [
      r.id,
      {
        id: r.id,
        subjectId: r.subject.id,
        type: r.type,
        objectId: r.object.id,
        from: r.from,
        to: r.to,
        backing: new Map(r.backing.map((b) => [b.claimId, b.stance])),
      },
    ])
  );
  return {
    entity: {
      id: dossier.entity.id,
      name: dossier.entity.name,
      qid: dossier.entity.qid,
    },
    relations,
    claims: new Map(
      [...claimsOf(memory).values()].map((c) => [c.id, citable(c)])
    ),
    facts: factsOf(memory, null),
    entities,
    qids: new Set(m.qids),
    records: new Set(m.seen),
  };
};
