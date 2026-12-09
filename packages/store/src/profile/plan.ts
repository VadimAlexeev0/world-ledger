import type {
  edition,
  entity,
  entityAlias,
  marker,
  relation,
  relationClaim,
} from "@world-ledger/db/schema/ledger";
import { relationTriple } from "@world-ledger/domain/contracts/check-upkeep";
import type { Backing } from "@world-ledger/domain/contracts/entity-editor";
import { newId } from "@world-ledger/domain/ids";
import { identityKey } from "@world-ledger/domain/keys";
import { deriveRelationLabel } from "@world-ledger/domain/trust";
import { relationTypes } from "@world-ledger/domain/vocabulary";
import type {
  EntityType,
  RelationStance,
  SubjectKind,
  TrustLabel,
} from "@world-ledger/domain/vocabulary";
import { commonsImageUrl } from "@world-ledger/domain/wikidata";
import type {
  WikidataImage,
  WikidataItem,
} from "@world-ledger/domain/wikidata";
import type { InferInsertModel } from "drizzle-orm";

import type { Touched } from "../filing/types";
import type { ProfileView, ProfileWrite, RelationState } from "./types";

// The planner: an entity editor's write and the ledger as it is now become the rows of one batch.
// Pure, so it is tested without a database. References follow merged records to what they now are;
// a claim or entity that has left is skipped with a note, never written. An entity given the
// Wikidata ID another entity holds is merged into that entity in code (architecture.md §6), and the
// rest of the write waits for that entity's own editor.

export interface RelationChange {
  id: string;
  set: { validFrom?: string; validTo?: string; label?: TrustLabel };
}

export interface MergePlan {
  from: string;
  into: string;
  // Relations of the merged entity: repointed to the survivor, folded into its twin, or deleted
  // when they would join the survivor to itself.
  repoint: { id: string; subjectId: string; objectId: string }[];
  fold: { id: string; into: string }[];
  drop: string[];
}

export interface ProfilePlan {
  entity: Partial<InferInsertModel<typeof entity>> | null;
  aliases: InferInsertModel<typeof entityAlias>[];
  search: { kind: "entity"; id: string; text: string }[];
  relations: InferInsertModel<typeof relation>[];
  relationChanges: RelationChange[];
  backing: InferInsertModel<typeof relationClaim>[];
  unbacking: { relationId: string; claimId: string }[];
  markers: InferInsertModel<typeof marker>[];
  edition: InferInsertModel<typeof edition> | null;
  merge: MergePlan | null;
  ids: Record<string, string>;
  touched: Touched;
  notes: string[];
}

export type ProfilePlanResult =
  | { ok: true; plan: ProfilePlan }
  | { ok: false; errors: string[] };

const LISTED = new Set<string>(relationTypes);
const PROPOSED = "proposed by the entity editor";
const DUPLICATE_PRIORITY = 2;
const MAX_ALIAS_CHARS = 60;
const MIN_ALIAS_CHARS = 3;
const LETTER = /\p{L}/u;

// Which picture stands for an entity of each type: a state by its flag, a body by its logo, a
// person or place by its image.
const IMAGE_ORDER: Record<EntityType, WikidataImage["kind"][]> = {
  state: ["flag", "emblem", "image"],
  organization: ["logo", "emblem", "flag", "image"],
  armed_group: ["logo", "flag", "emblem", "image"],
  person: ["image"],
  place: ["image", "flag", "emblem"],
  instrument: ["image", "logo"],
};

export const imageFor = (
  type: EntityType,
  images: WikidataImage[]
): { url: string; file: string } | null => {
  for (const kind of IMAGE_ORDER[type]) {
    const found = images.find((i) => i.kind === kind);
    if (found) {
      return { url: commonsImageUrl(found.file), file: found.file };
    }
  }
  return null;
};

/** Names from Wikidata worth matching documents by: real words, not codes or long formal titles. */
export const usefulAliases = (item: WikidataItem): string[] =>
  [...new Set([item.label, ...item.aliases])].filter(
    (a): a is string =>
      a !== null &&
      a.length >= MIN_ALIAS_CHARS &&
      a.length <= MAX_ALIAS_CHARS &&
      LETTER.test(a) &&
      identityKey(a).length >= MIN_ALIAS_CHARS
  );

const PREFIX_KINDS: Record<string, SubjectKind> = {
  ent: "entity",
  ev: "event",
  st: "story",
  cl: "claim",
  rel: "relation",
  as: "assertion",
};

/**
 * An entity merged into another (an exact Wikidata match, or an approved proposal): each of its
 * live relations is repointed to the survivor, folded into the survivor's twin, or deleted when it
 * would join the survivor to itself.
 */
export const planEntityMerge = (
  from: string,
  into: string,
  relations: Iterable<RelationState>,
  own: Iterable<RelationState>
): { plan: MergePlan; notes: string[] } => {
  const plan: MergePlan = { from, into, repoint: [], fold: [], drop: [] };
  const notes: string[] = [];
  const survivors = new Map<string, RelationState>();
  for (const r of relations) {
    const live = r.mergedInto === null && r.visibility !== "deleted";
    const theirs = r.subjectId === into || r.objectId === into;
    const mine = r.subjectId === from || r.objectId === from;
    if (theirs && !mine) {
      survivors.set(relationTriple(r.subjectId, r.type, r.objectId), r);
    } else if (!live && mine) {
      // A dead relation of the merged entity keeps its place, so a repointed one cannot take it.
      const s = r.subjectId === from ? into : r.subjectId;
      const o = r.objectId === from ? into : r.objectId;
      survivors.set(`dead|${relationTriple(s, r.type, o)}`, r);
    }
  }
  for (const r of own) {
    const subjectId = r.subjectId === from ? into : r.subjectId;
    const objectId = r.objectId === from ? into : r.objectId;
    if (subjectId === objectId) {
      plan.drop.push(r.id);
      continue;
    }
    const triple = relationTriple(subjectId, r.type, objectId);
    const twin = survivors.get(triple);
    if (twin && twin.mergedInto === null && twin.visibility !== "deleted") {
      plan.fold.push({ id: r.id, into: twin.id });
    } else if (twin || survivors.has(`dead|${triple}`)) {
      notes.push(
        `left ${r.id} on the merged entity: a dead relation holds its place`
      );
    } else {
      plan.repoint.push({ id: r.id, subjectId, objectId });
      survivors.set(triple, { ...r, subjectId, objectId });
    }
  }
  return { plan, notes };
};

class ProfilePlanner {
  readonly write: ProfileWrite;
  readonly view: ProfileView;
  readonly idOf: (prefix: string) => string;
  readonly now: Date;
  readonly notes: string[] = [];
  readonly ids: Record<string, string> = {};
  readonly touchedRelations = new Set<string>();
  readonly plan: ProfilePlan;

  constructor(
    write: ProfileWrite,
    view: ProfileView,
    idOf: (prefix: string) => string,
    now: Date
  ) {
    this.write = write;
    this.view = view;
    this.idOf = idOf;
    this.now = now;
    this.plan = {
      entity: null,
      aliases: [],
      search: [],
      relations: [],
      relationChanges: [],
      backing: [],
      unbacking: [],
      markers: [],
      edition: null,
      merge: null,
      ids: this.ids,
      touched: {},
      notes: this.notes,
    };
  }

  liveClaim(id: string): string | null {
    const live = this.view.liveClaims.get(id) ?? null;
    if (!live) {
      this.notes.push(`skipped ${id}, which has left the ledger`);
    }
    return live;
  }

  liveEntity(id: string): string | null {
    return id === this.write.entityId
      ? id
      : (this.view.liveEntities.get(id) ?? null);
  }

  /** The entity's own live relations. */
  ownRelations(): RelationState[] {
    const id = this.write.entityId;
    return [...this.view.relations.values()].filter(
      (r) =>
        (r.subjectId === id || r.objectId === id) &&
        r.mergedInto === null &&
        r.visibility !== "deleted"
    );
  }

  // Identity and enrichment ---------------------------------------------------------------------

  entityFields(): void {
    const { entity: current } = this.view;
    if (!current) {
      return;
    }
    const set: Partial<InferInsertModel<typeof entity>> = {};
    const { description, upkeep, item } = this.write;
    // An owner-set line stands until the owner undoes it (9 Dec).
    if (
      description &&
      description !== current.description &&
      !current.lineByOwner
    ) {
      set.description = description;
    }
    if (upkeep.qid && !current.qid) {
      set.qid = upkeep.qid;
    }
    const qid = current.qid ?? upkeep.qid;
    if (item && item.qid === qid) {
      set.wikidata = item;
      set.enrichedAt = this.now;
      set.wikidataDescription = item.description;
      if (item.country) {
        set.country = item.country;
      }
      const image = imageFor(current.type as EntityType, item.images);
      if (image) {
        set.image = image;
      }
      if (item.coordinates) {
        set.latitude = item.coordinates.latitude;
        set.longitude = item.coordinates.longitude;
      }
      for (const alias of usefulAliases(item)) {
        const aliasKey = identityKey(alias);
        if (!this.view.aliasKeys.has(aliasKey)) {
          this.view.aliasKeys.add(aliasKey);
          this.plan.aliases.push({
            aliasKey,
            entityId: current.id,
            alias,
            language: "en",
          });
          this.plan.search.push({
            kind: "entity",
            id: current.id,
            text: alias,
          });
        }
      }
    }
    this.plan.entity = Object.keys(set).length > 0 ? set : null;
  }

  // Relations -----------------------------------------------------------------------------------

  /** A relation's backing after the write: kept, added and dropped claims, by live ID. */
  readonly backingAfter = new Map<string, Map<string, RelationStance>>();

  backingOf(r: RelationState): Map<string, RelationStance> {
    let after = this.backingAfter.get(r.id);
    if (!after) {
      after = new Map(r.backing);
      this.backingAfter.set(r.id, after);
    }
    return after;
  }

  addBacking(r: RelationState, list: Backing[]): void {
    const after = this.backingOf(r);
    for (const b of list) {
      const claimId = this.liveClaim(b.claim);
      if (claimId && after.get(claimId) !== b.stance) {
        after.set(claimId, b.stance);
        this.plan.backing.push({ relationId: r.id, claimId, stance: b.stance });
        this.touchedRelations.add(r.id);
      }
    }
  }

  dates(r: RelationState, from: string | null, to: string | null): void {
    const set: RelationChange["set"] = {};
    if (from && from !== r.validFrom) {
      set.validFrom = from;
    }
    if (to && to !== r.validTo) {
      set.validTo = to;
    }
    if (Object.keys(set).length > 0) {
      this.plan.relationChanges.push({ id: r.id, set });
      this.touchedRelations.add(r.id);
    }
  }

  updates(): void {
    const own = new Map(this.ownRelations().map((r) => [r.id, r]));
    for (const u of this.write.upkeep.relations) {
      const r = own.get(u.relation);
      if (!r) {
        this.notes.push(
          `skipped ${u.relation}, which is no longer its relation`
        );
        continue;
      }
      this.dates(r, u.from, u.to);
      this.addBacking(r, u.add);
      const after = this.backingOf(r);
      for (const id of u.drop) {
        const claimId = this.view.liveClaims.get(id) ?? id;
        if (after.delete(claimId)) {
          this.plan.unbacking.push({ relationId: r.id, claimId });
          this.touchedRelations.add(r.id);
        }
      }
    }
  }

  created(): void {
    const byTriple = new Map(
      [...this.view.relations.values()].map((r) => [
        relationTriple(r.subjectId, r.type, r.objectId),
        r,
      ])
    );
    for (const [i, n] of this.write.upkeep.newRelations.entries()) {
      const subjectId = this.liveEntity(n.subject);
      const objectId = this.liveEntity(n.object);
      if (!(subjectId && objectId) || subjectId === objectId) {
        this.notes.push(
          `skipped new relation ${i}: its two ends are not two entities in the ledger`
        );
        continue;
      }
      const triple = relationTriple(subjectId, n.type, objectId);
      const existing = byTriple.get(triple);
      if (
        existing &&
        existing.mergedInto === null &&
        existing.visibility !== "deleted"
      ) {
        this.dates(existing, n.from, n.to);
        this.addBacking(existing, n.backing);
        this.ids[`n${i}`] = existing.id;
        continue;
      }
      if (existing) {
        this.notes.push(
          `skipped new relation ${i}: ${existing.id} holds its place and is ${existing.mergedInto ? "merged" : "deleted"}`
        );
        continue;
      }
      const state: RelationState = {
        id: this.idOf("rel"),
        subjectId,
        type: n.type,
        objectId,
        validFrom: n.from,
        validTo: n.to,
        label: null,
        mergedInto: null,
        visibility: "visible",
        backing: new Map(),
      };
      this.plan.relations.push({
        id: state.id,
        subjectId,
        type: n.type,
        objectId,
        validFrom: n.from,
        validTo: n.to,
        proposedReason: LISTED.has(n.type) ? null : (n.reason ?? PROPOSED),
      });
      byTriple.set(triple, state);
      this.view.relations.set(state.id, state);
      this.addBacking(state, n.backing);
      this.ids[`n${i}`] = state.id;
      this.touchedRelations.add(state.id);
    }
  }

  /** Every relation of the entity takes its label from its backing, by rule (rules-5). */
  labels(): void {
    for (const r of this.ownRelations()) {
      const evidence = [...this.backingOf(r).entries()].map(
        ([claimId, stance]) => ({
          stance,
          label: this.view.claimLabels.get(claimId) ?? null,
        })
      );
      const label = deriveRelationLabel(evidence);
      if (label === r.label) {
        continue;
      }
      const change = this.plan.relationChanges.find((c) => c.id === r.id);
      if (change) {
        change.set.label = label;
      } else {
        this.plan.relationChanges.push({ id: r.id, set: { label } });
      }
      this.touchedRelations.add(r.id);
    }
  }

  // Merge ---------------------------------------------------------------------------------------

  merge(into: string): void {
    const from = this.write.entityId;
    const { plan, notes } = planEntityMerge(
      from,
      into,
      this.view.relations.values(),
      this.ownRelations()
    );
    this.notes.push(...notes);
    this.plan.merge = plan;
    this.ids.merged_into = into;
    this.notes.push(
      `merged ${from} into ${into}, which holds Wikidata ID ${this.write.upkeep.qid}; its editor writes the page`
    );
  }

  // Markers and the edition ---------------------------------------------------------------------

  markers(): void {
    const { entityId, sessionId, upkeep } = this.write;
    for (const d of upkeep.duplicates) {
      const other = this.liveEntity(d.entity);
      if (!other || other === entityId || this.view.openDuplicates.has(other)) {
        continue;
      }
      this.view.openDuplicates.add(other);
      this.plan.markers.push({
        id: this.idOf("mk"),
        subjectKind: "entity",
        subjectId: entityId,
        kind: "duplicate_suspected",
        origin: "model",
        reason: d.reason,
        evidence: { other, session: sessionId },
        priority: DUPLICATE_PRIORITY,
      });
    }
    for (const m of upkeep.markers) {
      const kind = PREFIX_KINDS[m.subject.split("_")[0] ?? ""];
      if (!kind) {
        this.notes.push(
          `dropped a marker on ${m.subject}, which is not a record`
        );
        continue;
      }
      this.plan.markers.push({
        id: this.idOf("mk"),
        subjectKind: kind,
        subjectId: m.subject,
        kind: "note",
        origin: "model",
        reason: m.reason,
        evidence: { session: sessionId, entity: entityId },
        priority: m.priority,
      });
    }
  }

  edition(): void {
    const { edition, entityId, revision, sessionId } = this.write;
    if (!edition) {
      return;
    }
    // A sentence whose every claim has left would be marked as resting on nothing: it goes.
    const profile = edition.profile.flatMap((s) => {
      const cites = s.cites.flatMap((id) => {
        if (!id.startsWith("cl_")) {
          return [id];
        }
        const live = this.view.liveClaims.get(id) ?? null;
        return live ? [live] : [];
      });
      if (!cites.some((c) => c.startsWith("cl_"))) {
        this.notes.push(
          `dropped a profile sentence whose claims have left: "${s.text}"`
        );
        return [];
      }
      return [{ ...s, cites: [...new Set(cites)] }];
    });
    if (profile.length === 0) {
      this.notes.push("wrote no edition: no sentence still rests on a claim");
      return;
    }
    const next = Math.max(revision, this.view.lastRevision + 1);
    if (next !== revision) {
      this.notes.push(`wrote the edition as revision ${next}, past the latest`);
    }
    this.ids.revision = String(next);
    this.plan.edition = {
      subjectKind: "entity",
      subjectId: entityId,
      revision: next,
      body: { profile },
      sessionId: sessionId === "code" ? null : sessionId,
    };
  }

  run(): ProfilePlanResult {
    const { entityId, upkeep } = this.write;
    if (!this.view.entity) {
      return {
        ok: false,
        errors: [`entity ${entityId} is no longer in the ledger`],
      };
    }
    const holder =
      upkeep.qid && !this.view.entity.qid ? this.view.qidHolder : null;
    if (holder) {
      this.merge(holder);
      this.markers();
      this.plan.touched = {
        entity: [entityId, holder],
        relation: [
          ...(this.plan.merge?.repoint.map((r) => r.id) ?? []),
          ...(this.plan.merge?.fold.flatMap((f) => [f.id, f.into]) ?? []),
          ...(this.plan.merge?.drop ?? []),
        ],
      };
      return { ok: true, plan: this.plan };
    }
    this.entityFields();
    this.updates();
    this.created();
    this.labels();
    this.markers();
    this.edition();
    this.plan.touched = {
      entity: [entityId],
      relation: [...this.touchedRelations],
    };
    return { ok: true, plan: this.plan };
  }
}

export const planProfile = (
  write: ProfileWrite,
  view: ProfileView,
  idOf: (prefix: string) => string = newId,
  now: Date = new Date()
): ProfilePlanResult => new ProfilePlanner(write, view, idOf, now).run();
